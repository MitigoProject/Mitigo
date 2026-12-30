// SSRF guard for server-side outbound fetches to user-supplied URLs
// (webhooks and backup destinations). Pure helpers only - the DNS resolution
// check lives in api.server.js and uses ipIsBlocked on every resolved address.
//
// Blocked: non-http(s) schemes (http only where explicitly allowed), URLs with
// embedded credentials, loopback/private/link-local/reserved/documentation IP
// ranges (including IPv4-mapped IPv6 and numeric IP encodings like
// http://2130706433/), localhost and intranet-style hostnames, single-label
// hostnames, and cloud metadata endpoints.

const NUMERIC_V4 = (h) => {
  // WHATWG URL normally normalizes these already, but check the raw forms too:
  // a lone decimal/hex/octal number (2130706433, 0x7f000001, 017700000001).
  if (/^\d+$/.test(h)) {
    const n = Number(h);
    return Number.isFinite(n) && n >= 0 && n <= 4294967295 ? n : null;
  }
  if (/^0x[0-9a-f]+$/i.test(h)) {
    const n = parseInt(h, 16);
    return Number.isFinite(n) && n <= 4294967295 ? n : null;
  }
  return null;
};

export function ipv4ToInt(host) {
  const h = String(host || "")
    .trim()
    .toLowerCase();
  const num = NUMERIC_V4(h);
  if (num !== null) return num;
  const parts = h.split(".");
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) return null;
  const octets = parts.map(Number);
  if (octets.some((o) => o > 255)) return null;
  // Reject leading-zero octets (octal ambiguity, e.g. 0300.0250.0001.0001).
  if (parts.some((p) => p.length > 1 && p.startsWith("0"))) return null;
  return ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
}

// [network address, prefix length] IPv4 ranges that must never be fetched:
// "this host", RFC1918 private, CGNAT, loopback, link-local (incl. cloud
// metadata 169.254.169.254), IETF protocol assignments, documentation
// TEST-NETs, benchmarking, multicast and reserved space.
const V4_BLOCKED = [
  [0x00000000, 8], // 0.0.0.0/8
  [0x0a000000, 8], // 10.0.0.0/8 private
  [0x64400000, 10], // 100.64.0.0/10 CGNAT
  [0x7f000000, 8], // 127.0.0.0/8 loopback
  [0xa9fe0000, 16], // 169.254.0.0/16 link-local (cloud metadata)
  [0xac100000, 12], // 172.16.0.0/12 private
  [0xc0000000, 24], // 192.0.0.0/24 protocol assignments
  [0xc0000200, 24], // 192.0.2.0/24 TEST-NET-1
  [0xc0a80000, 16], // 192.168.0.0/16 private
  [0xc6120000, 15], // 198.18.0.0/15 benchmarking
  [0xc6336400, 24], // 198.51.100.0/24 TEST-NET-2
  [0xcb007100, 24], // 203.0.113.0/24 TEST-NET-3
  [0xe0000000, 4], // 224.0.0.0/4 multicast
  [0xf0000000, 4], // 240.0.0.0/4 reserved (incl. 255.255.255.255)
];

export function ipIsBlocked(ip) {
  const s = String(ip || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!s) return true;
  // IPv6 forms.
  if (s.includes(":")) {
    if (s === "::1" || s === "::") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return ipIsBlocked(mapped[1]);
    const first = s.split(":")[0];
    if (/^[0-9a-f]{1,4}$/.test(first)) {
      const v = parseInt(first, 16);
      if ((v & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((v & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
      if ((v & 0xff00) === 0xff00) return true; // ff00::/8 multicast
      if (s.startsWith("2001:db8") || s.startsWith("2001:0db8")) return true; // documentation
      if (v === 0x0100) return true; // 100::/64 discard prefix
    }
    return s.startsWith("::ffff:"); // anything else mapped without dotted form: block
  }
  const n = ipv4ToInt(s);
  if (n === null) return false; // not an IP literal; hostname checks apply instead
  return V4_BLOCKED.some(([net, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (n & mask) >>> 0 === (net & mask) >>> 0;
  });
}

export function isIpLiteral(host) {
  const s = String(host || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  return s.includes(":") || ipv4ToInt(s) !== null;
}

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".home",
  ".lan",
  ".intranet",
  ".corp",
  ".private",
];
const BLOCKED_HOSTS_EXACT = new Set([
  "localhost",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

export function hostnameBlocked(hostname) {
  const h = String(hostname || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^\[|\]$/g, "");
  if (!h) return true;
  if (BLOCKED_HOSTS_EXACT.has(h)) return true;
  if (BLOCKED_SUFFIXES.some((sfx) => h.endsWith(sfx))) return true;
  if (isIpLiteral(h)) return ipIsBlocked(h);
  if (!h.includes(".")) return true; // single-label names resolve inside the local network
  return false;
}

// Returns a human-readable problem string, or null when the URL passes all
// static checks. DNS resolution (rebinding) is checked separately by the caller.
export function outboundUrlProblem(rawUrl, { allowHttp = false } = {}) {
  let u;
  try {
    u = new URL(String(rawUrl || ""));
  } catch {
    return "Enter a valid URL";
  }
  const schemeOk = u.protocol === "https:" || (allowHttp && u.protocol === "http:");
  if (!schemeOk)
    return allowHttp ? "URL must start with https:// (or http://)" : "URL must start with https://";
  if (u.username || u.password)
    return "URLs with embedded credentials are not allowed - use the credential fields instead";
  if (hostnameBlocked(u.hostname))
    return "That host is a private, local or reserved address and is blocked";
  return null;
}
