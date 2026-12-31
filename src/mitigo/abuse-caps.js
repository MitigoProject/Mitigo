// Abuse caps: per-person and per-address ceilings that keep one account or one
// visitor from filling the deployment.
//
// These are deployment policy, not tenant settings: no project screen can
// change them, and every refusal names the cap and what to do next instead of
// failing with a bare "Server error".
//
//   dailyReportsPerUser   one account can create this many reports in the last
//                         24 hours (rolling; drafts count, because a draft is a
//                         report row and is how a volume abuser would work)
//   signupsPerIpPerDay    one client address can create this many accounts in
//                         the last 24 hours (rolling)
//
// A missing, zero or junk setting falls back to the default, so a typo can
// never remove a ceiling. Values come from the environment on every call, so
// changing one and redeploying takes effect without a database change.

export const ABUSE_CAP_DEFAULTS = {
  dailyReportsPerUser: 30,
  signupsPerIpPerDay: 4,
};

/** Rolling 24 hour window, in milliseconds. */
export const ABUSE_WINDOW_MS = 24 * 60 * 60 * 1000;

const positiveInt = (raw, fallback) => {
  const n = Number(String(raw ?? "").trim());
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};

/**
 * The caps for this deployment. `env` is read on every call so a redeploy is
 * enough to change one; invalid values fall back to the default.
 */
export function abuseCaps(env = process.env) {
  const dailyReportsPerUser = positiveInt(
    env["MITIGO_DAILY_REPORTS_PER_USER"],
    ABUSE_CAP_DEFAULTS.dailyReportsPerUser,
  );
  const signupsPerIpPerDay = positiveInt(
    env["MITIGO_SIGNUPS_PER_IP_PER_DAY"],
    ABUSE_CAP_DEFAULTS.signupsPerIpPerDay,
  );
  return { dailyReportsPerUser, signupsPerIpPerDay, windowMs: ABUSE_WINDOW_MS };
}

/** The start of the rolling window, as an ISO timestamp. */
export const abuseWindowStart = (nowMs = Date.now(), windowMs = ABUSE_WINDOW_MS) =>
  new Date(nowMs - windowMs).toISOString();

// Refusals explain the situation and the way forward in plain language. The
// ceilings themselves are deployment policy and live in docs (and .env.example),
// not in the app: a message says what ran out, when it resets and what to do,
// without printing the number.

/** The report cap message shown when the cap is reached. */
export function reportCapMessage(windowMs = ABUSE_WINDOW_MS) {
  const hours = Math.max(1, Math.round(windowMs / 3600000));
  return (
    `You have reached the reporting allowance for the last ${hours} hours. Existing reports stay ` +
    `readable and editable, and the allowance frees up as older reports age out of the window. ` +
    `Keep the next finding as a draft in your notes and file it once it clears, or ask a project ` +
    `manager to file bulk work through the API.`
  );
}

/** The signup cap message shown when the cap is reached. */
export function signupCapMessage(windowMs = ABUSE_WINDOW_MS) {
  const hours = Math.max(1, Math.round(windowMs / 3600000));
  return (
    `Too many new accounts have been created from this network in the last ${hours} hours. Sign ` +
    `in with an account you already have, or try creating one again once the earlier accounts ` +
    `age out of the window.`
  );
}

/**
 * Whether a count of existing rows has reached a cap. Counts at or above the
 * cap are refused; an allowlist entry bypasses the cap entirely.
 */
export const capReached = (count, cap, allowlisted = false) =>
  allowlisted ? false : Number(count) >= Number(cap);

/**
 * Usernames (`SUPABASE_ALLOWED_EMAILS`, `MITIGO_REPORT_CAP_ALLOWLIST`) are
 * emails or `@domain` entries separated by commas or whitespace. Only the
 * shape of the list matters here: the caller compares the address itself.
 */
export const parseAllowlist = (raw) =>
  String(raw ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

/** True when an email matches an allowlist entry (exact address or @domain). */
export function allowlistedEmail(email, rawList) {
  const addr = String(email ?? "")
    .trim()
    .toLowerCase();
  if (!addr) return false;
  for (const entry of parseAllowlist(rawList)) {
    if (entry === addr) return true;
    if (entry.startsWith("@") && addr.endsWith(entry)) return true;
  }
  return false;
}
