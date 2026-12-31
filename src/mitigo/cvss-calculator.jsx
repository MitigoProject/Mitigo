import React from "react";
import { METRICS, parseVector, scoreCvss } from "./cvss.js";

export function CvssCalculator({ version, vector, onChange }) {
  const picked = parseVector(version, vector);
  const result = scoreCvss(version, picked);
  return (
    <fieldset
      style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14, marginBottom: 12 }}
    >
      <legend className="m" style={{ padding: "0 6px" }}>
        Score calculator (CVSS {version})
      </legend>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))",
          columnGap: 10,
        }}
      >
        {METRICS[version].map(([key, label, options]) => (
          <label key={key}>
            {label}
            <select
              value={picked[key]}
              onChange={(e) => onChange(scoreCvss(version, { ...picked, [key]: e.target.value }))}
            >
              <option value="">Choose…</option>
              {Object.entries(options).map(([v, text]) => (
                <option key={v} value={v}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <p role="status" className="m">
        {result.score === undefined ? (
          "Choose every option to get the score."
        ) : (
          <>
            Score <b style={{ color: "var(--txt)" }}>{result.score}</b> -{" "}
            <span className={result.severity}>{result.severity}</span>
          </>
        )}
      </p>
    </fieldset>
  );
}
