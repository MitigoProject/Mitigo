// First-party, strictly functional cookies. Mitigo sets no advertising,
// analytics or cross-site cookies. Everything below exists only to remember a
// choice the visitor made on this device (appearance and default view).

export const COOKIE_PREFIX = "mitigo_";

export function readCookie(name) {
  if (typeof document === "undefined") return "";
  const wanted = COOKIE_PREFIX + name;
  const parts = String(document.cookie || "").split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === wanted) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return "";
}

export function writeCookie(name, value, days = 365) {
  if (typeof document === "undefined") return false;
  const maxAge = Math.max(0, Math.round(days * 86400));
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_PREFIX}${name}=${encodeURIComponent(String(value))}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
  return true;
}

export function removeCookie(name) {
  if (typeof document === "undefined") return false;
  const secure =
    typeof location !== "undefined" && location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE_PREFIX}${name}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
  return true;
}

// Shown on the privacy page and in the appearance card so the inventory is
// never out of date with what the code actually writes.
export const COOKIE_INVENTORY = [
  {
    name: "mitigo_appearance",
    purpose:
      "Remembers your accent colour, font and text size so the page loads in your chosen look.",
    duration: "1 year",
    category: "Preference",
  },
  {
    name: "mitigo_theme",
    purpose: "Remembers Dark, Light or System so the first paint is not the wrong theme.",
    duration: "1 year",
    category: "Preference",
  },
  {
    name: "mitigo_view",
    purpose: "Remembers your default tracker view and landing page.",
    duration: "1 year",
    category: "Preference",
  },
  {
    name: "mitigo_guest",
    purpose:
      "Marks that this browser holds a local guest workspace id. Guest data itself stays in this browser storage, not in the cookie.",
    duration: "Session",
    category: "Functional",
  },
];

export const STORAGE_INVENTORY = [
  {
    key: "mitigo-appearance",
    purpose:
      "Local copy of your appearance choices for first-paint rendering. Mirrors the mitigo_appearance cookie.",
    category: "Preference",
  },
  {
    key: "mitigo-theme",
    purpose: "Local copy of your theme choice. Mirrors the mitigo_theme cookie.",
    category: "Preference",
  },
  {
    key: "mitigo-guest-session / mitigo-guest-data:*",
    purpose:
      "Guest mode workspace: the project, findings and notes you created without signing in. Never leaves this browser.",
    category: "Functional",
  },
  {
    key: "mitigo-next",
    purpose:
      "Remembers the page you were heading to before you signed in, so you land there afterwards.",
    category: "Functional",
  },
  {
    key: "supabase.auth.token",
    purpose:
      "Your signed-in session token, written by the Supabase client. Without it you would have to sign in again on every page load.",
    category: "Essential",
  },
];
