// Per-user appearance: accent colour, font family and base text size.
// Pure helpers live here so they can be unit tested; applying them only
// touches CSS custom properties and data attributes on the document.

import "@fontsource-variable/inter";

export const ACCENTS = [
  { id: "violet", name: "Violet", hex: "#7c3aed" },
  { id: "blue", name: "Blue", hex: "#2563eb" },
  { id: "cyan", name: "Cyan", hex: "#0891b2" },
  { id: "teal", name: "Teal", hex: "#0d9488" },
  { id: "lime", name: "Lime", hex: "#65a30d" },
  { id: "amber", name: "Amber", hex: "#d97706" },
  { id: "rose", name: "Rose", hex: "#e11d48" },
  { id: "pink", name: "Pink", hex: "#db2777" },
];

export const FONTS = [
  { id: "nohemi", name: "Nohemi (default)", stack: "'Nohemi', system-ui, sans-serif" },
  {
    id: "inter",
    name: "Inter",
    stack: "'Inter Variable', Inter, ui-sans-serif, system-ui, sans-serif",
  },
  {
    id: "system",
    name: "System UI",
    stack: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  },
  { id: "serif", name: "Serif", stack: "Georgia, 'Times New Roman', serif" },
  {
    id: "mono",
    name: "Monospace",
    stack: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  },
];

export const SIZES = [
  { id: "small", name: "Small", px: 13 },
  { id: "default", name: "Default", px: 14 },
  { id: "large", name: "Large", px: 16 },
];

export const DEFAULT_APPEARANCE = { accent: "violet", font: "nohemi", size: "default", custom: "" };

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function normalizeHex(value) {
  const m = HEX_RE.exec(String(value || "").trim());
  if (!m) return "";
  let h = m[1];
  if (h.length === 3)
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  return "#" + h.toLowerCase();
}

const toRgb = (hex) => {
  const h = normalizeHex(hex).slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};
const toHex = (rgb) =>
  "#" +
  rgb
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("");

// Mix a hex colour towards white (amount > 0) or black (amount < 0).
export function shade(hex, amount) {
  const norm = normalizeHex(hex);
  if (!norm) return "";
  const target = amount >= 0 ? 255 : 0;
  const k = Math.min(1, Math.abs(amount));
  return toHex(toRgb(norm).map((v) => v + (target - v) * k));
}

// Pick the readable text colour for a filled background colour.
export function onColor(hex) {
  const [r, g, b] = toRgb(hex || "#000000");
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? "#111113" : "#ffffff";
}

export function accentHex(appearance) {
  const a = appearance || {};
  const custom = normalizeHex(a.custom);
  if (custom) return custom;
  return (ACCENTS.find((x) => x.id === a.accent) || ACCENTS[0]).hex;
}

export function fontFor(appearance) {
  const a = appearance || {};
  return FONTS.find((x) => x.id === a.font) || FONTS[0];
}

export function sizeFor(appearance) {
  const a = appearance || {};
  return SIZES.find((x) => x.id === a.size) || SIZES.find((x) => x.id === "default");
}

export function normalizeAppearance(input) {
  const a = input && typeof input === "object" ? input : {};
  return {
    accent:
      ACCENTS.some((x) => x.id === a.accent) || normalizeHex(a.custom)
        ? String(a.accent || DEFAULT_APPEARANCE.accent)
        : DEFAULT_APPEARANCE.accent,
    font: FONTS.some((x) => x.id === a.font) ? a.font : DEFAULT_APPEARANCE.font,
    size: SIZES.some((x) => x.id === a.size) ? a.size : DEFAULT_APPEARANCE.size,
    custom: normalizeHex(a.custom),
  };
}

// Resolve "System" to a concrete theme so the CSS only ever sees dark or light.
export function resolveTheme(theme, prefersDark) {
  if (theme === "Light") return "light";
  if (theme === "System") return prefersDark ? "dark" : "light";
  return "dark";
}

export const APPEARANCE_KEY = "mitigo-appearance";

export function readStoredAppearance() {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    return raw ? normalizeAppearance(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function storeAppearance(appearance) {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(normalizeAppearance(appearance)));
  } catch {
    /* storage blocked */
  }
}

export function applyAppearance(input) {
  if (typeof document === "undefined") return null;
  const a = normalizeAppearance(input);
  const root = document.documentElement;
  const hex = accentHex(a);
  root.style.setProperty("--pur", hex);
  root.style.setProperty("--lil", shade(hex, 0.42));
  root.style.setProperty("--on-accent", onColor(hex));
  if (a.accent === DEFAULT_APPEARANCE.accent && !a.custom) root.style.removeProperty("--pur");
  root.style.setProperty("--app-font", fontFor(a).stack);
  document.body.style.setProperty("--app-font-size", sizeFor(a).px + "px");
  document.body.dataset.accent = a.custom ? "custom" : a.accent;
  document.body.dataset.font = a.font;
  document.body.dataset.fontSize = a.size;
  return a;
}
