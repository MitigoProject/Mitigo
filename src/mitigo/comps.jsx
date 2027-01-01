import React from "react";
import { useApp, fmtAgo, SEVS } from "./store.jsx";
import { Icon } from "./icons.jsx";

export const Grid = ({ children, three }) => (
  <div className={"grid" + (three ? " three" : "")}>{children}</div>
);
export const Card = ({ title, sub, children, wide, className = "" }) => (
  <section className={`card ${wide ? "wide" : ""} ${className}`}>
    {title ? (
      <h2>
        {title}
        {sub ? <span className="sub">{sub}</span> : null}
      </h2>
    ) : null}
    {children}
  </section>
);
// A page with several sections picks one from a single compact dropdown next
// to its title instead of a strip of pills that wraps onto two lines and eats
// the top of the screen. Native <select> so keyboard, screen readers and the
// browser's own menu all keep working.
export const SectionSelect = ({ sections = [], value, onChange, label = "Section" }) => (
  <label className="sec-pick" title={label}>
    <span className="sr-only">{label}</span>
    <select aria-label={label} value={value} onChange={(e) => onChange && onChange(e.target.value)}>
      {sections.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label}
        </option>
      ))}
    </select>
    <Icon name="chevronDown" size={15} className="sec-pick-chev" />
  </label>
);

// Page title row. The icon comes from the current route when the page does
// not name one itself, so every section gets its line icon for free.
export const Head = ({ title, muted, actions, icon, section }) => {
  const ctx = useApp();
  const page = ctx?.route?.page || "";
  return (
    <div className="head">
      <h1>
        <Icon name={icon || page} size={22} strokeWidth={1.9} className="head-ic" />
        {title}
        {muted ? <span className="m"> {muted}</span> : null}
      </h1>
      <div className="row head-tools">
        {section ? <SectionSelect {...section} /> : null}
        {actions}
      </div>
    </div>
  );
};
export const Btn = ({ children, onClick, kind = "", go, disabled, title }) => {
  const { nav } = useApp();
  return (
    <button
      className={kind}
      disabled={disabled}
      title={title}
      onClick={(e) => {
        if (go) nav(go);
        if (onClick) onClick(e);
      }}
    >
      {children}
    </button>
  );
};
export const F = ({ label, value = "", onChange, type = "text", error, placeholder }) => (
  <label>
    {label}
    <input
      type={type}
      className={error ? "err-input" : ""}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange && onChange(e.target.value)}
    />
    {error ? <span style={{ color: "var(--red)", fontSize: 12 }}>{error}</span> : null}
  </label>
);
export const TA = ({ label, value = "", onChange, placeholder }) => (
  <label>
    {label}
    <textarea
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange && onChange(e.target.value)}
    />
  </label>
);
export const Sel = ({ label, value = "", onChange, options, options2 }) => {
  const opts = options || options2 || [];
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange && onChange(e.target.value)}>
        {(Array.isArray(opts) ? opts : opts.split(",")).map((o) => {
          const [v, l] = String(o).split("|");
          return (
            <option key={v} value={v}>
              {l || v}
            </option>
          );
        })}
      </select>
    </label>
  );
};
export const Chk = ({ options, checked, onChange }) => {
  const arr = Array.isArray(checked) ? checked : options;
  return options.map((o) => (
    <label
      className="cb"
      key={o}
      style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--txt)" }}
    >
      <input
        type="checkbox"
        style={{ width: "auto" }}
        checked={arr.includes(o)}
        onChange={() => onChange(arr.includes(o) ? arr.filter((x) => x !== o) : [...arr, o])}
      />
      {o}
    </label>
  ));
};
export const ChkOne = ({ label, checked, onChange }) => (
  <label
    className="cb"
    style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--txt)" }}
  >
    <input
      type="checkbox"
      style={{ width: "auto" }}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
    {label}
  </label>
);
export const refCell = (r) => (
  <span key="id" data-id={r.id}>
    {r.refId}
  </span>
);
export const SevPill = ({ sev }) => (
  <span className={`p ${SEVS.includes(sev) ? sev : ""}`}>{sev}</span>
);
export const StPill = ({ status }) => (
  <span className={`p st-${status.replace(/ /g, "")}`}>{status}</span>
);
export const Table = ({ cols, rows, onRow }) => (
  <div className="table-wrap">
    <table>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr
            key={i}
            data-go={onRow ? 1 : undefined}
            tabIndex={onRow ? 0 : undefined}
            onClick={onRow ? () => onRow(r) : undefined}
            onKeyDown={(e) => {
              if (onRow && e.key === "Enter") onRow(r);
            }}
          >
            {r.map((cell, j) => (
              <td key={j}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
export const List = ({ items }) => (
  <div>
    {items.map((x, i) => (
      <p className="folder" key={i}>
        {x}
      </p>
    ))}
  </div>
);
export const Empty = ({ title, note, cta, go, onCta, icon }) => {
  const page = useApp()?.route?.page || "";
  return (
    <Card wide title={null} className="empty-card">
      <div className="empty-hero">
        <span className="empty-ic" aria-hidden="true">
          <Icon name={icon || page || "sparkles"} size={26} strokeWidth={1.6} />
        </span>
        <h2 style={{ fontSize: 20, marginBottom: 8 }}>{title}</h2>
        <p className="m" style={{ marginBottom: 16 }}>
          {note}
        </p>
        {cta && (
          <Btn kind="pri" go={go} onClick={onCta}>
            {cta}
          </Btn>
        )}
      </div>
    </Card>
  );
};
export const NoProject = ({
  title = "No project yet",
  note = "Create a project to use this page - you become its Project Manager.",
}) => <Empty title={title} note={note} cta="Create project" go="projects" />;
export const Toast = () => {
  const { toast } = useApp();
  if (!toast) return null;
  // Long refusals (a limit, a storage ceiling) wrap and stay readable instead
  // of being cut to one line; short confirmations look exactly as before.
  const long = String(toast.msg || "").length > 90;
  return (
    <div
      className={"toast" + (toast.err ? " err" : "") + (long ? " long" : "")}
      role={toast.err ? "alert" : "status"}
      aria-live={toast.err ? "assertive" : "polite"}
    >
      {toast.msg}
    </div>
  );
};
export const Modal = ({ title, children, onClose }) => (
  <div
    className="modal"
    onClick={(e) => {
      if (e.target === e.currentTarget && onClose) onClose();
    }}
  >
    <div className="box">
      <div className="head" style={{ marginBottom: 10 }}>
        <h2 style={{ fontSize: 17 }}>{title}</h2>
        {onClose && <Btn onClick={onClose}>Close</Btn>}
      </div>
      {children}
    </div>
  </div>
);
export const Chart = ({ series, labels, height = 150, width = 300 }) => {
  const W = width,
    H = height,
    PAD = 10;
  const all = series.flatMap((s) => s.values);
  const max = Math.max(1, ...all);
  const stepX = (W - 20) / Math.max(1, labels.length - 1);
  const pt = (v, i) => [10 + i * stepX, H - 20 - (v / max) * (H - 34)];
  const path = (vals) => {
    const p = vals.map((v, i) => pt(v, i));
    let dstr = `M${p[0][0]} ${p[0][1]}`;
    for (let i = 1; i < p.length; i++) {
      const [x0, y0] = p[i - 1],
        [x1, y1] = p[i];
      const mx = (x0 + x1) / 2;
      dstr += ` C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
    }
    return dstr;
  };
  const peakIdx = series[0].values.indexOf(Math.max(...series[0].values));
  const [px, py] = pt(series[0].values[peakIdx], peakIdx);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Chart">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d9f560" stopOpacity=".28" />
          <stop offset="1" stopColor="#d9f560" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M0 ${14 + i * ((H - 34) / 3)}H${W}`} stroke="var(--line)" />
      ))}
      {series.map((s, si) => (
        <g key={si}>
          {s.area && (
            <path
              d={`${path(s.values)} L ${10 + (labels.length - 1) * stepX} ${H - 20} L 10 ${H - 20} Z`}
              fill="url(#g)"
            />
          )}
          <path
            d={path(s.values)}
            fill="none"
            stroke={s.color}
            strokeWidth="2"
            strokeDasharray={s.dashed ? "5" : undefined}
          />
        </g>
      ))}
      <path d={`M${px} 0V${H - 20}`} stroke="var(--lime)" strokeDasharray="2 3" />
      <circle cx={px} cy={py} r="4" fill="var(--bg)" stroke="var(--lime)" strokeWidth="2" />
      <rect
        x={Math.min(px + 6, W - 74)}
        y={Math.max(2, py - 22)}
        width="72"
        height="18"
        rx="5"
        fill="var(--bg)"
        stroke="var(--line2)"
      />
      <text className="tip" x={Math.min(px + 12, W - 68)} y={Math.max(14, py - 9)}>
        {series[0].values[peakIdx]} reported
      </text>
      {labels.map((l, i) => (
        <text
          key={i}
          x={10 + i * stepX}
          y={H - 5}
          textAnchor={i && i === labels.length - 1 ? "end" : undefined}
        >
          {l}
        </text>
      ))}
    </svg>
  );
};
export const Heat = ({ matrix, rowLabels, colLabels, peak }) => (
  <div className="heat">
    <span></span>
    {colLabels.map((c) => (
      <span key={c}>{c}</span>
    ))}
    {matrix.map((row, y) => (
      <React.Fragment key={y}>
        <span>{rowLabels[y]}</span>
        {row.map((v, x) => {
          const inten = Math.max(0.14, v === 0 ? 0.14 : Math.min(1, 0.3 + v * 0.35));
          return (
            <b
              key={x}
              className={peak && peak[0] === x && peak[1] === y ? "hot" : ""}
              style={{ opacity: inten }}
            />
          );
        })}
      </React.Fragment>
    ))}
  </div>
);
export const heatBuckets = (reports) => {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const cols = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const rows = ["9am", "11am", "1pm", "3pm", "5pm"];
  const m = rows.map(() => cols.map(() => 0));
  let peak = null,
    best = 0;
  reports.forEach((r) => {
    const dt = new Date(r.createdAt);
    const hIdx = Math.min(rows.length - 1, Math.max(0, Math.floor((dt.getHours() - 9) / 2)));
    const cIdx = cols.indexOf(days[dt.getDay()]);
    if (cIdx >= 0) {
      m[hIdx][cIdx]++;
      if (m[hIdx][cIdx] > best) {
        best = m[hIdx][cIdx];
        peak = [cIdx, hIdx];
      }
    }
  });
  return { m, rows, cols, peak };
};
export const TimeAgo = ({ iso }) => <span className="m">{fmtAgo(iso)}</span>;
export const Avatar = ({ u, big }) =>
  u?.avatarUrl ? (
    <img
      className={"avatar" + (big ? " big2" : "")}
      src={u.avatarUrl}
      alt={u.name || "avatar"}
      style={{ objectFit: "cover" }}
    />
  ) : (
    <span className={"avatar" + (big ? " big2" : "")}>
      {(u?.name || "?")
        .split(" ")
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase()}
    </span>
  );
export const download = (name, content, type) => {
  const blob = new Blob([content], { type: type || "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
};
