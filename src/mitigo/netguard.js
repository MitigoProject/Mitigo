









const NUMERIC_V4 = (h) => {
  
  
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
  
  if (parts.some((p) => p.length > 1 && p.startsWith("0"))) return null;
  return ((octets[0] << 24) >>> 0) + (octets[1] << 16) + (octets[2] << 8) + octets[3];
}





const V4_BLOCKED = [
  [0x00000000, 8], 
  [0x0a000000, 8], 
  [0x64400000, 10], 
  [0x7f000000, 8], 
  [0xa9fe0000, 16], 
  [0xac100000, 12], 
  [0xc0000000, 24], 
  [0xc0000200, 24], 
  [0xc0a80000, 16], 
  [0xc6120000, 15], 
  [0xc6336400, 24], 
  [0xcb007100, 24], 
  [0xe0000000, 4], 
  [0xf0000000, 4], 
];

export function ipIsBlocked(ip) {
  const s = String(ip || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!s) return true;
  
  if (s.includes(":")) {
    if (s === "::1" || s === "::") return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s);
    if (mapped) return ipIsBlocked(mapped[1]);
    const first = s.split(":")[0];
    if (/^[0-9a-f]{1,4}$/.test(first)) {
      const v = parseInt(first, 16);
      if ((v & 0xffc0) === 0xfe80) return true; 
      if ((v & 0xfe00) === 0xfc00) return true; 
      if ((v & 0xff00) === 0xff00) return true; 
      if (s.startsWith("2001:db8") || s.startsWith("2001:0db8")) return true; 
      if (v === 0x0100) return true; 
    }
    return s.startsWith("::ffff:"); 
  }
  const n = ipv4ToInt(s);
  if (n === null) return false; 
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
  if (!h.includes(".")) return true; 
  return false;
}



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
