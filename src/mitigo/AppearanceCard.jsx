import React from "react";
import { useApp } from "./store.jsx";
import { Card, Sel, Btn } from "./comps.jsx";
import {
  ACCENTS,
  FONTS,
  SIZES,
  DEFAULT_APPEARANCE,
  normalizeAppearance,
  accentHex,
  normalizeHex,
} from "./appearance.js";
import { writeCookie, COOKIE_INVENTORY } from "./cookies.js";

export function AppearanceCard() {
  const ctx = useApp();
  const current = normalizeAppearance(ctx.user?.prefs?.appearance || DEFAULT_APPEARANCE);
  const active = accentHex(current);

  const set = (patch) => {
    const next = normalizeAppearance({ ...current, ...patch });
    // Persist the presentation choice in a first-party cookie as well as the
    // profile: the cookie paints the page before the account loads.
    writeCookie("appearance", JSON.stringify(next), 365);
    writeCookie("theme", ctx.theme || "Dark", 365);
    ctx.setAppearance(patch);
  };
  const pickTheme = (theme) => {
    writeCookie("theme", theme, 365);
    ctx.setTheme(theme);
  };
  return (
    <Card title="Appearance" sub="accent, font and text size follow your account" className="wide">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Saved to your profile so it follows you to every device, and remembered in a first-party
        cookie on this browser so the page paints in your colours before your account has finished
        loading.
      </p>

      <p style={{ fontSize: 13, marginBottom: 4 }}>
        <b>Theme</b>
      </p>
      <div className="row" style={{ marginBottom: 14 }}>
        {["Dark", "Light", "System"].map((t) => (
          <Btn
            key={t}
            kind={ctx.theme === t ? "pri" : ""}
            onClick={() => pickTheme(t)}
            title={
              t === "System" ? "Follows your operating system light or dark setting" : undefined
            }
          >
            {t}
          </Btn>
        ))}
      </div>

      <p style={{ fontSize: 13, marginBottom: 4 }}>
        <b>Accent colour</b>
      </p>
      <div className="appearance-swatches" role="group" aria-label="Accent colour">
        {ACCENTS.map((a) => (
          <button
            key={a.id}
            type="button"
            className={"appearance-swatch" + (active === a.hex && !current.custom ? " on" : "")}
            style={{ background: a.hex }}
            onClick={() => set({ accent: a.id, custom: "" })}
            aria-label={a.name}
            aria-pressed={active === a.hex && !current.custom}
            title={a.name}
          />
        ))}
      </div>
      <div className="row" style={{ marginBottom: 14 }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
          Custom colour
          <input
            type="color"
            aria-label="Custom accent colour"
            value={active}
            onChange={(e) => set({ custom: normalizeHex(e.target.value) || "" })}
            style={{ width: 44, height: 32, padding: 2 }}
          />
        </label>
        <code style={{ fontSize: 12 }}>{active}</code>
        {current.custom ? (
          <Btn onClick={() => set({ custom: "", accent: "violet" })}>Reset accent</Btn>
        ) : null}
      </div>

      <p style={{ fontSize: 13, marginBottom: 4 }}>
        <b>Font</b>
      </p>
      <div className="row" style={{ marginBottom: 14 }}>
        {FONTS.map((f) => (
          <Btn
            key={f.id}
            kind={current.font === f.id ? "pri" : ""}
            onClick={() => set({ font: f.id })}
            title={`Preview ${f.name}`}
          >
            <span style={{ fontFamily: f.stack }}>{f.name}</span>
          </Btn>
        ))}
      </div>

      <p style={{ fontSize: 13, marginBottom: 4 }}>
        <b>Text size</b>
      </p>
      <div className="row" style={{ marginBottom: 14 }}>
        {SIZES.map((s) => (
          <Btn
            key={s.id}
            kind={current.size === s.id ? "pri" : ""}
            onClick={() => set({ size: s.id })}
          >
            {s.name}
          </Btn>
        ))}
      </div>

      <div className="row">
        <Btn onClick={() => ctx.resetAppearance()}>Reset to defaults</Btn>
        <span className="m" style={{ fontSize: 12 }}>
          Mitigo sets no advertising or analytics cookies. The only cookies are the preferences
          listed under <a href="/privacy">Privacy</a> ({COOKIE_INVENTORY.length} entries).
        </span>
      </div>
    </Card>
  );
}
