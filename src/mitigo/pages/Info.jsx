import React, { useState } from "react";
import { Card, Head, Btn, download } from "../comps.jsx";
import { DocsGuide } from "../DocsGuide.jsx";
import { renderMarkdown } from "../markdown.js";
import { PRIVACY, TERMS, LEGAL_UPDATED, legalBlocks } from "../legal-content.js";
import { COOKIE_INVENTORY, STORAGE_INVENTORY } from "../cookies.js";

export function Docs() {
  return <DocsGuide />;
}

function LegalSection({ sec }) {
  return (
    <div>
      <h3>{sec.heading}</h3>
      {(sec.body || []).map((b, i) =>
        b.startsWith("- ") ? (
          <ul key={i}>
            {b.split("\n").map((line, j) => (
              <li
                key={j}
                dangerouslySetInnerHTML={{ __html: renderMarkdown(line.replace(/^-\s+/, "")) }}
              />
            ))}
          </ul>
        ) : (
          <div
            key={i}
            className="legal-p"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(b) }}
          />
        ),
      )}
      {sec.table && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {sec.table.head.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sec.table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j} dangerouslySetInnerHTML={{ __html: renderMarkdown(c) }} />
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(sec.after || []).map((a, i) => (
        <p key={i} dangerouslySetInnerHTML={{ __html: renderMarkdown(a) }} />
      ))}
      {sec.post && <p dangerouslySetInnerHTML={{ __html: renderMarkdown(sec.post) }} />}
    </div>
  );
}

// Turns the on-screen legal content into the same simple block stream the
// report exporters (PDF, Word, Markdown, HTML) already know how to render.
function exportLegal(doc, format) {
  const blocks = legalBlocks(doc);
  const esc = (v) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const mdOf = (v) => String(v ?? "").replace(/</g, "&lt;");
  if (format === "md") {
    const md = blocks
      .map((x) => {
        if (x.h) return `${"#".repeat(x.h)} ${mdOf(x.text)}`;
        if (x.p !== undefined) return mdOf(x.p);
        const cell = (c) =>
          mdOf(c).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
        const row = (r) => `| ${r.map(cell).join(" | ")} |`;
        return [
          row(x.table.head),
          row(x.table.head.map(() => "---")),
          ...x.table.rows.map(row),
        ].join("\n");
      })
      .join("\n\n");
    return md;
  }
  if (format === "txt") {
    const lines = [];
    for (const x of blocks) {
      if (x.h)
        lines.push(
          "",
          "=".repeat(Math.min(60, x.text.length + 4)),
          x.text.toUpperCase(),
          "=".repeat(Math.min(60, x.text.length + 4)),
        );
      else if (x.p !== undefined) lines.push(x.p.replace(/\*\*/g, ""));
      else lines.push(...x.table.rows.map((r) => r.join("  |  ")));
    }
    return lines.join("\n");
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(doc.title)} | Mitigo</title>
<style>body{font:13px/1.6 system-ui,sans-serif;color:#111;max-width:900px;margin:24px auto;padding:0 16px}
table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #ccc;padding:6px 9px;text-align:left;vertical-align:top}
th{background:#eee}p{margin-bottom:8px}h1{font-size:22px}h2{font-size:16px;margin-top:18px}</style></head><body>
${blocks
  .map((x) =>
    x.h
      ? `<h${x.h + (x.h === 1 ? 0 : 1)}>${esc(x.text)}</h${x.h + (x.h === 1 ? 0 : 1)}>`
      : x.p !== undefined
        ? `<p>${esc(x.p.replace(/\*\*/g, ""))}</p>`
        : `<table><tr>${x.table.head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${x.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`,
  )
  .join("\n")}
</body></html>`;
}

function LegalPage({ doc, kind }) {
  const [busy, setBusy] = useState("");
  const downloadText = (format, ext, mime) => {
    const content = exportLegal(doc, format);
    const name = `mitigo-${kind}-${LEGAL_UPDATED.replace(/\s+/g, "-").toLowerCase()}.${ext}`;
    if (format === "html") {
      // Print to PDF uses the browser dialog so no client library is needed.
      const w = window.open("", "_blank");
      if (w) {
        w.document.write(content);
        w.document.close();
        setTimeout(() => w.print(), 400);
      }
      return;
    }
    download(name, content, mime);
  };
  const downloadPdf = async () => {
    setBusy("pdf");
    try {
      const pdfMake = (await import("pdfmake/build/pdfmake")).default;
      pdfMake.addVirtualFileSystem((await import("pdfmake/build/vfs_fonts")).default);
      const blocks = legalBlocks(doc);
      const size = { 1: 18, 2: 14, 3: 12 };
      const blob = await pdfMake
        .createPdf({
          pageSize: "A4",
          defaultStyle: { fontSize: 9.5 },
          content: blocks.map((x) =>
            x.h
              ? { text: x.text, fontSize: size[x.h] || 11, bold: true, margin: [0, 10, 0, 4] }
              : x.p !== undefined
                ? { text: x.p.replace(/\*\*/g, ""), margin: [0, 0, 0, 4] }
                : {
                    table: {
                      headerRows: 1,
                      widths: x.table.head.map(() => "*"),
                      body: [
                        x.table.head.map((c) => ({ text: c, bold: true })),
                        ...x.table.rows.map((r) =>
                          r.map((c) => ({ text: String(c).replace(/\*\*/g, "") })),
                        ),
                      ],
                    },
                    layout: "lightHorizontalLines",
                    margin: [0, 0, 0, 8],
                  },
          ),
        })
        .getBlob();
      download(
        `mitigo-${kind}-${LEGAL_UPDATED.replace(/\s+/g, "-").toLowerCase()}.pdf`,
        await blob.arrayBuffer(),
        "application/pdf",
      );
    } catch {
      /* fall back to the print window */ downloadText("html", "html", "text/html");
    }
    setBusy("");
  };
  return (
    <>
      <Head
        title={doc.title}
        muted={doc.subtitle}
        actions={
          <>
            <Btn kind="pri" disabled={busy === "pdf"} onClick={downloadPdf}>
              {busy === "pdf" ? "Preparing…" : "Download PDF"}
            </Btn>
            <Btn onClick={() => downloadText("md", "md", "text/markdown;charset=utf-8")}>
              Markdown
            </Btn>
            <Btn onClick={() => downloadText("txt", "txt", "text/plain;charset=utf-8")}>Text</Btn>
            <Btn onClick={() => downloadText("html", "html", "text/html;charset=utf-8")}>Print</Btn>
            <a className="btnlink" href="/docs">
              Guide
            </a>
          </>
        }
      />
      <div className="legal" style={{ maxWidth: 980, margin: "0 auto" }}>
        <Card className="wide">
          <div className="legal-note">
            <b>Where this comes from.</b> Mitigo is open source software, MIT licensed, not a
            company. There is no operating organisation, no hosted subscription and no analytics
            vendor. This page describes what the published source actually does and was last
            reviewed on {LEGAL_UPDATED}. You can export it as PDF, Markdown, plain text or HTML with
            the buttons above.
          </div>
          <p dangerouslySetInnerHTML={{ __html: renderMarkdown(doc.intro) }} />
          {doc.sections.map((sec) => (
            <LegalSection key={sec.heading} sec={sec} />
          ))}
          {kind === "privacy" && (
            <>
              <h3>Appendix: exactly what is stored on this device</h3>
              <p>
                Preferences written by this application. No advertising, analytics or cross-site
                cookies exist.
              </p>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Cookie</th>
                      <th>Purpose</th>
                      <th>Duration</th>
                      <th>Category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {COOKIE_INVENTORY.map((c) => (
                      <tr key={c.name}>
                        <td>
                          <code>{c.name}</code>
                        </td>
                        <td>{c.purpose}</td>
                        <td>{c.duration}</td>
                        <td>{c.category}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Storage key</th>
                      <th>Purpose</th>
                      <th>Category</th>
                    </tr>
                  </thead>
                  <tbody>
                    {STORAGE_INVENTORY.map((s) => (
                      <tr key={s.key}>
                        <td>
                          <code>{s.key}</code>
                        </td>
                        <td>{s.purpose}</td>
                        <td>{s.category}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <p className="m" style={{ fontSize: 12, marginTop: 14 }}>
            Source and issue tracker:{" "}
            <a href="https://github.com/MitigoProject/Mitigo" target="_blank" rel="noreferrer">
              github.com/MitigoProject/Mitigo
            </a>
            . Read the <a href="/docs">guide</a> for how the product works.
          </p>
        </Card>
      </div>
    </>
  );
}

export function Privacy() {
  return <LegalPage doc={PRIVACY} kind="privacy" />;
}

export function Terms() {
  return <LegalPage doc={TERMS} kind="terms" />;
}
