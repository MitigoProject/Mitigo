import React from "react";

export const SEV_COLOR = {
  Critical: "var(--red)",
  High: "var(--org)",
  Medium: "var(--lime)",
  Low: "var(--lil)",
  Info: "var(--mut)",
};

export const Kpi = ({ label, value, note, tone, onClick }) => {
  const cls = "kpi" + (tone ? " " + tone : "");
  const inner = (
    <>
      <p className="m">{label}</p>
      <div className="big">{value}</div>
      <p className="m note">{note}</p>
    </>
  );

  if (onClick)
    return (
      <button type="button" className={cls} onClick={onClick} title={`${label}: ${value} - open`}>
        {inner}
      </button>
    );
  return <div className={cls}>{inner}</div>;
};

export const Legend = ({ items }) => (
  <ul className="legend">
    {items.map((i) => (
      <li key={i.label}>
        <i style={{ background: i.color }} />
        {i.label}
        <b>{i.value}</b>
      </li>
    ))}
  </ul>
);

export const Donut = ({ items, center, caption }) => {
  const total = items.reduce((a, i) => a + i.value, 0);
  let offset = 0;
  return (
    <div className="donut">
      <svg
        viewBox="0 0 42 42"
        role="img"
        aria-label={`${caption}: ${items.map((i) => `${i.label} ${i.value}`).join(", ")}`}
      >
        <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--chip)" strokeWidth="5" />
        {items
          .filter((i) => i.value > 0)
          .map((i) => {
            const pct = (i.value / total) * 100;
            const seg = (
              <circle
                key={i.label}
                cx="21"
                cy="21"
                r="15.915"
                fill="none"
                stroke={i.color}
                strokeWidth="5"
                strokeDasharray={`${pct} ${100 - pct}`}
                strokeDashoffset={25 - offset}
              >
                <title>{`${i.label}: ${i.value}`}</title>
              </circle>
            );
            offset += pct;
            return seg;
          })}
        <text x="21" y="21.5" className="num">
          {center ?? total}
        </text>
        <text x="21" y="26.5" className="cap">
          {caption}
        </text>
      </svg>
      <Legend items={items} />
    </div>
  );
};

export const HBars = ({ rows, empty = "No findings yet." }) => {
  const sum = (r) => r.parts.reduce((a, p) => a + p.value, 0);
  const max = Math.max(1, ...rows.map(sum));
  if (!rows.length) return <p className="m">{empty}</p>;
  return (
    <div className="hbars">
      {rows.map((r, i) => (
        <div key={i}>
          <span className="lbl" title={r.label}>
            {r.label}
          </span>
          <span className="track">
            {r.parts
              .filter((p) => p.value > 0)
              .map((p, j) => (
                <i
                  key={j}
                  style={{ width: (p.value / max) * 100 + "%", background: p.color }}
                  title={`${p.name}: ${p.value}`}
                />
              ))}
          </span>
          <b>{sum(r)}</b>
        </div>
      ))}
    </div>
  );
};

export const VBars = ({ items }) => {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div
      className="vbars"
      style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)},1fr)` }}
    >
      {items.map((i) => (
        <div key={i.label}>
          <b>{i.value}</b>
          <span>
            <i
              style={{
                height: (i.value / max) * 100 + "%",
                minHeight: i.value > 0 ? "4px" : "0",
                background: i.color || "var(--pur)",
              }}
            />
          </span>
          <small>{i.label}</small>
        </div>
      ))}
    </div>
  );
};
