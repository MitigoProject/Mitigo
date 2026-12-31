import React, { useMemo, useRef, useState } from "react";
import { renderMarkdown } from "./markdown.js";

export function Markdown({ text, className = "" }) {
  const html = useMemo(() => renderMarkdown(text || ""), [text]);
  if (!String(text || "").trim()) return <p className="m">-</p>;
  return <div className={"md " + className} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function MarkdownField({ label, value = "", onChange, placeholder, rows = 6 }) {
  const [preview, setPreview] = useState(false);
  const ref = useRef(null);
  const insert = (before, after = "", placeholderText = "text") => {
    const ta = ref.current;
    if (!ta) return;
    const { selectionStart: s, selectionEnd: e } = ta;
    const sel = value.slice(s, e) || placeholderText;
    const next = value.slice(0, s) + before + sel + after + value.slice(e);
    onChange(next);
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(s + before.length, s + before.length + sel.length);
    });
  };
  return (
    <div style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
        <span style={{ color: "var(--mut)" }}>{label}</span>
        <span className="row">
          <button type="button" className={!preview ? "on" : ""} onClick={() => setPreview(false)}>
            Write
          </button>
          <button type="button" className={preview ? "on" : ""} onClick={() => setPreview(true)}>
            Preview
          </button>
        </span>
      </div>
      {preview ? (
        <div className="md md-box">
          <Markdown text={value} />
        </div>
      ) : (
        <>
          <textarea
            ref={ref}
            value={value}
            rows={rows}
            placeholder={placeholder}
            onChange={(e) => onChange && onChange(e.target.value)}
          />
          <div className="row" style={{ marginTop: 6 }}>
            <button type="button" onClick={() => insert("## ", "", "Heading")}>
              H2
            </button>
            <button type="button" onClick={() => insert("**", "**", "bold text")}>
              Bold
            </button>
            <button type="button" onClick={() => insert("- ", "", "list item")}>
              List
            </button>
            <button type="button" onClick={() => insert("```\n", "\n```", "code")}>
              Code block
            </button>
            <button
              type="button"
              onClick={() => insert("[", "](https://example.com)", "link text")}
            >
              Link
            </button>
            <span className="m" style={{ fontSize: 11.5 }}>
              Markdown: headings, **bold**, lists, tables, code fences, links.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
