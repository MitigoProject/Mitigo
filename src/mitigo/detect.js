// Fast anomaly / incident detection over an account's own security signals.
//
// Pure and dependency-free on purpose: it is called by the server for the
// signed-in account, by guest mode for the active guest, and directly by tests.
// It never fetches anything - the caller hands it the rows it is allowed to
// read (the account's own login_events and activity_events, and audit rows
// for the projects the account can see).
//
// "Fast" means: O(n) over rows already loaded, worst case a few hundred rows,
// no per-event work beyond a map lookup, and no timers - so it can run on every
// dashboard load without burning CPU.

const MIN = 60000;
const HOUR = 3600000;
const DAY = 86400000;

const ms = (at) => {
  const t = new Date(at || 0).getTime();
  return Number.isFinite(t) ? t : 0;
};

function deviceNameOf(e) {
  return (
    String(e.device_name || e.deviceName || "").trim() ||
    String(e.ua || "")
      .trim()
      .slice(0, 60) ||
    "unknown device"
  );
}

function ipOf(e) {
  return String(e.ip_hash || e.ipHash || "").trim();
}

/**
 * Turn raw signal rows into ranked findings.
 *
 * @param {object} input
 * @param {Array} input.logins  login_events rows: {kind, device_name, ip_hash, at}
 * @param {Array} input.actions activity_events rows: {kind, detail, at}
 * @param {Array} input.audit   optional audit rows: {action, detail, created_at}
 * @param {number} [input.now]  injectable clock (tests)
 * @param {number} [input.baselineDays] how far back the "known" window reaches
 * @returns {{score:number, level:string, signals:Array, summary:object}}
 */
export function detectAnomalies({
  logins = [],
  actions = [],
  audit = [],
  now = Date.now(),
  baselineDays = 30,
} = {}) {
  const baselineStart = now - baselineDays * DAY;
  const rows = (logins || [])
    .filter((e) => e && e.at)
    .map((e) => ({ ...e, _at: ms(e.at) }))
    .filter((e) => e._at > 0)
    .sort((a, b) => a._at - b._at);

  const acts = (actions || [])
    .filter((e) => e && e.at)
    .map((e) => ({ ...e, _at: ms(e.at) }))
    .filter((e) => e._at > 0)
    .sort((a, b) => a._at - b._at);

  const signals = [];
  const add = (id, severity, title, detail, at, evidence) => {
    signals.push({
      id,
      severity,
      title,
      detail,
      at: at ? new Date(at).toISOString() : null,
      evidence: evidence || null,
    });
  };

  // ---------------------------------------------------------------- devices
  // A device that never appeared before the baseline window, signing in now.
  // This is the classic "someone else has my password" signal and it is the
  // first thing the dashboard should show.
  const seenBefore = new Map(); // device name -> first seen time
  for (const e of rows) {
    const name = deviceNameOf(e);
    if (!seenBefore.has(name)) seenBefore.set(name, e._at);
  }
  for (const [name, firstAt] of seenBefore) {
    if (firstAt > baselineStart && firstAt >= now - DAY) {
      const count = rows.filter((e) => deviceNameOf(e) === name).length;
      add(
        "new-device:" + name,
        count > 1 ? "high" : "medium",
        "Sign-in from a device not seen before",
        `${name} first appeared ${new Date(firstAt).toISOString().slice(0, 16).replace("T", " ")} UTC` +
          (count > 1 ? ` and has signed in ${count} times since.` : "."),
        firstAt,
        { device: name, count },
      );
    }
  }

  // ------------------------------------------------------------- IP velocity
  // Several distinct network fingerprints inside a short window. The account is
  // either on a travelling link or an attacker has the session; either way it
  // is worth surfacing immediately.
  const distinctIps = new Map();
  for (const e of rows) {
    const ip = ipOf(e);
    if (!ip) continue;
    distinctIps.set(ip, distinctIps.get(ip) || { first: e._at, last: e._at, n: 0 });
    const rec = distinctIps.get(ip);
    rec.last = Math.max(rec.last, e._at);
    rec.n += 1;
  }
  const ipList = [...distinctIps.entries()];
  for (const [ip, a] of ipList) {
    for (const [other, b] of ipList) {
      if (ip >= other) continue;
      const gap = Math.abs(a.last - b.last);
      if (gap <= MIN * 30) {
        add(
          "ip-velocity:" + [ip, other].sort().join(":"),
          "high",
          "Two different networks signed in within 30 minutes",
          `Two distinct network fingerprints were active ${Math.round(gap / MIN)} minute(s) apart. ` +
            "If you did not switch networks yourself, sign out everywhere and change your password.",
          Math.max(a.last, b.last),
          { first: ip.slice(0, 8), second: other.slice(0, 8), gapMs: gap },
        );
        break;
      }
    }
    if (signals.some((s) => s.id.startsWith("ip-velocity:"))) break;
  }

  // ---------------------------------------------------------- session replay
  // The same device name on a new network fingerprint in the same minute as a
  // sign-in is the signature of a stolen token being replayed from elsewhere.
  const byDevice = new Map();
  for (const e of rows) {
    const name = deviceNameOf(e);
    if (!byDevice.has(name)) byDevice.set(name, []);
    byDevice.get(name).push(e);
  }
  for (const [name, list] of byDevice) {
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const cur = list[i];
      const a = ipOf(prev);
      const b = ipOf(cur);
      if (a && b && a !== b && cur._at - prev._at <= MIN * 10) {
        add(
          "replay:" + name + ":" + cur._at,
          "high",
          "Same device appeared on a new network in minutes",
          `"${name}" signed in from a different network ${Math.round((cur._at - prev._at) / 1000)}s after its last sign-in. ` +
            "That pattern can mean a session was copied to another machine.",
          cur._at,
          { device: name, gapMs: cur._at - prev._at },
        );
        break;
      }
    }
  }

  // ------------------------------------------------------------ action burst
  // A spike of mutations in one minute - mass edit, mass delete, or a runaway
  // script. Counted in one pass over the actions already loaded.
  const perMinute = new Map();
  for (const e of acts) {
    const bucket = Math.floor(e._at / MIN);
    perMinute.set(bucket, (perMinute.get(bucket) || 0) + 1);
  }
  for (const [bucket, n] of perMinute) {
    if (n >= 20) {
      add(
        "burst:" + bucket,
        n >= 60 ? "high" : "medium",
        "Large burst of account activity",
        `${n} recorded actions in a single minute (${new Date(bucket * MIN).toISOString().slice(0, 16).replace("T", " ")} UTC). ` +
          "Check the activity log below for anything you did not do.",
        bucket * MIN,
        { count: n },
      );
    }
  }

  // ------------------------------------------------------- privilege changes
  // Role/ownership changes in the audit trail are the highest-value target for
  // an attacker who already has a session, so flag recent ones.
  const recentAudit = (audit || [])
    .filter((a) => a && a.created_at)
    .map((a) => ({ ...a, _at: ms(a.created_at) }))
    .filter((a) => a._at >= now - 7 * DAY);
  const priv = recentAudit.filter((a) =>
    /role|owner|transfer|invite|member|permission|api key/i.test(String(a.action || "")),
  );
  if (priv.length) {
    const latest = priv.sort((a, b) => b._at - a._at)[0];
    add(
      "privilege",
      priv.length >= 5 ? "medium" : "low",
      "Recent permission or membership changes",
      `${priv.length} role/membership change(s) in the last 7 days; latest: ${String(latest.action || "change")}` +
        (latest.detail ? ` - ${String(latest.detail).slice(0, 80)}` : "") +
        ".",
      latest._at,
      { count: priv.length },
    );
  }

  // ------------------------------------------------------------------- score
  const weights = { high: 30, medium: 15, low: 5 };
  const score = Math.min(
    100,
    signals.reduce((a, s) => a + (weights[s.severity] || 5), 0),
  );

  // Keep the most serious first, then most recent, and cap the list so the card
  // stays readable and the response stays small.
  const rank = { high: 0, medium: 1, low: 2 };
  signals.sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || ms(b.at) - ms(a.at));

  const knownDevices = [...seenBefore.keys()];
  const recent = rows.filter((e) => e._at >= now - 24 * HOUR).length;
  return {
    score,
    level: score >= 60 ? "critical" : score >= 30 ? "high" : score > 0 ? "elevated" : "clear",
    signals: signals.slice(0, 20),
    summary: {
      signInsLast24h: recent,
      knownDevices: knownDevices.length,
      distinctNetworks: distinctIps.size,
      actionsLast24h: acts.filter((e) => e._at >= now - 24 * HOUR).length,
      checkedAt: new Date(now).toISOString(),
      windowDays: baselineDays,
    },
  };
}
