import { strToU8, zipSync } from "fflate";
import { customFieldLines } from "./details.js";

const MIME = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  csv: "text/csv;charset=utf-8",
  json: "application/json",
  xml: "application/xml",
  html: "text/html;charset=utf-8",
  md: "text/markdown;charset=utf-8",
  zip: "application/zip",
};

const SHORT = [
  ["severity", "Severity"],
  ["status", "Status"],
  ["cvss", "CVSS"],
  ["cvssVersion", "CVSS version"],
  ["cvssVector", "CVSS vector"],
  ["cwe", "CWE"],
  ["owasp", "OWASP"],
  ["cve", "CVE"],
  ["type", "Type"],
  ["asset", "Asset"],
  ["endpoint", "Endpoint"],
  ["reporter", "Reporter"],
  ["assignee", "Assignee"],
  ["discovered", "Discovered"],
  ["due", "Due"],
  ["created", "Created"],
  ["closed", "Closed"],
  ["tags", "Tags"],
];
const LONG = [
  ["description", "Description"],
  ["impact", "Impact"],
  ["businessImpact", "Business impact"],
  ["steps", "Steps to reproduce"],
  ["poc", "Proof of concept"],
  ["pocLinks", "PoC file links (external)"],
  ["remediation", "Remediation"],
  ["affectedVersions", "Affected versions"],
  ["customDetails", "Project fields"],
  ["references", "References"],
  ["fix", "Fix"],
  ["revalidation", "Revalidation"],
];

const SECRET_KEY = /(creds|token|secret|hash|password|b64|avatar)/i;
export function redactDeep(v) {
  if (Array.isArray(v)) return v.map(redactDeep);
  if (v && typeof v === "object")
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => !SECRET_KEY.test(k))
        .map(([k, val]) => [k, redactDeep(val)]),
    );
  return v;
}
const ruleRows = (rules) =>
  Object.entries(rules || {}).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.entries(v).map(([sk, sv]) => [k + "." + sk, sv])
      : [[k, Array.isArray(v) ? v.join(", ") : v]],
  );

export function buildBundle(
  ctx,
  { projectIds, reportId = "", filter = "All", texts = {}, audit = {} },
) {
  const who = (id) => (id ? ctx.userByName(id).name : "");
  const keep = (r) =>
    reportId
      ? r.id === reportId
      : filter === "Open only"
        ? !["Closed", "Risk Accepted", "Duplicate", "False Positive"].includes(r.status)
        : filter === "Closed only"
          ? r.status === "Closed"
          : true;
  const projects = projectIds.map((pid) => {
    const p = ctx.projectOf(pid);
    const rawFindings = ctx.reportsIn(pid).filter(keep);
    return {
      name: p.name,
      description: p.description || "",
      rules: ctx.rulesFor?.(pid) || {},
      roles: (ctx.roles?.[pid] || []).map((r) => ({
        name: r.name,
        permissions: (r.perms || []).join(", "),
      })),
      invites: (ctx.invites || [])
        .filter((i) => i.projectId === pid)
        .map((i) => ({
          email: i.email,
          role: i.role,
          status: i.status,
          expiresAt: i.expiresAt,
          invitedBy: who(i.invitedBy),
        })),
      notifications: (ctx.notifications || [])
        .filter((n) => rawFindings.some((r) => r.id === n.reportId))
        .map((n) => ({
          report: rawFindings.find((r) => r.id === n.reportId)?.refId || "",
          kind: n.kind || "",
          read: n.read ? "yes" : "no",
          at: n.at,
          text: n.text,
        })),
      apiKeys: (ctx.apiKeys || [])
        .filter((k) => k.projectId === pid)
        .map((k) => ({
          name: k.name,
          prefix: k.prefix,
          createdAt: k.createdAt || k.created_at || "",
        })),
      webhooks: (ctx.webhooks || [])
        .filter((w) => w.projectId === pid)
        .map((w) => ({ url: w.url, events: w.events })),
      findings: rawFindings.map((r) => ({
        id: r.refId,
        title: r.title,
        severity: r.severity,
        status: r.status,
        cvss: r.cvss,
        cvssVersion: r.cvssVersion,
        cvssVector: r.cvssVector,
        cwe: r.cwe,
        owasp: r.owasp,
        cve: r.cve,
        type: r.type,
        asset: r.assetId ? ctx.assetName(r.assetId) : "",
        endpoint: r.endpoint,
        reporter: who(r.reporterId),
        assignee: who(r.assigneeId),
        discovered: r.discoveryDate || "",
        due: r.dueDate || "",
        created: r.createdAt || "",
        closed: r.closedAt || "",
        tags: r.tags,
        description: r.description,
        impact: r.impact,
        businessImpact: r.details?.businessImpact || "",
        steps: r.steps,
        poc: r.poc,
        pocLinks: r.details?.pocLinks || r.pocLinks || "",
        remediation: r.remediation,
        affectedVersions: r.details?.affectedVersions || "",
        customDetails: customFieldLines(r.details, ctx.rulesFor?.(pid)?.customFields || []).join(
          "\n",
        ),
        references: r.refs,
        fix: r.fix
          ? [r.fix.commit, r.fix.notes, who(r.fix.by), r.fix.at].filter(Boolean).join("\n")
          : "",
        revalidation: r.reval
          ? [
              r.reval.status,
              r.reval.reason,
              r.reval.note,
              r.reval.build,
              r.reval.evidence,
              r.reval.resultNote,
            ]
              .filter(Boolean)
              .join("\n")
          : "",
        comments: (r.comments || []).map((c) => ({ by: who(c.who), at: c.at, text: c.text })),
        history: (r.history || []).map((h) => ({ status: h.status, by: who(h.who), at: h.at })),
        files: (r.files || []).map((f) => ({
          id: f.id,
          name: f.name,
          size: f.size,
          uploadedBy: who(f.uploadedBy),
        })),
      })),
      assets: reportId
        ? []
        : ctx.assetsIn(pid).map((a) => ({
            name: a.name,
            type: a.type,
            url: a.url,
            env: a.env,
            criticality: a.criticality,
            owner: who(a.ownerId),
            stack: a.stack,
            scope: a.scope,
          })),
      members: reportId
        ? []
        : ctx.projectMembers(pid).map((m) => ({
            name: who(m.userId),
            email: ctx.userByName(m.userId).email,
            role: m.role === "custom" ? m.customRole : m.role,
          })),
      audit: (audit[pid] || []).map((a) => ({
        at: a.at,
        by: who(a.who),
        action: a.action,
        item: a.item,
      })),
    };
  });
  const only = reportId ? projects[0]?.findings[0] : null;
  return {
    title: only
      ? `${only.id} ${only.title}`
      : projects.length === 1
        ? `${projects[0].name} pentest report`
        : "All projects pentest report",
    generatedAt: new Date().toISOString(),
    generatedBy: ctx.user ? { name: ctx.user.name, email: ctx.user.email } : null,
    summary: texts.summary || "",
    scope: texts.scope || "",
    methodology: texts.methodology || "",
    single: !!reportId,
    projects,

    auditLog: (ctx.audit || []).map((a) => ({
      project: a.projectId ? ctx.projectOf(a.projectId)?.name || a.projectId : "",
      at: a.at,
      by: who(a.who),
      action: a.action,
      item: a.item,
    })),

    state: redactDeep(ctx.data || {}),
  };
}

function sheets(b) {
  const each = (fn) => b.projects.flatMap((p) => fn(p).map((row) => [p.name, ...row]));
  const findings = {
    name: "Findings",
    head: ["Project", "ID", "Title", ...SHORT.map((x) => x[1]), ...LONG.map((x) => x[1])],
    rows: each((p) =>
      p.findings.map((f) => [
        f.id,
        f.title,
        ...SHORT.map((x) => f[x[0]]),
        ...LONG.map((x) => f[x[0]]),
      ]),
    ),
  };
  const perFinding = (name, head, key, row) => ({
    name,
    head: ["Project", "Finding", ...head],
    rows: each((p) => p.findings.flatMap((f) => f[key].map((x) => [f.id, ...row(x)]))),
  });
  return [
    findings,
    {
      name: "Summary",
      head: ["Field", "Value"],
      rows: [
        ["Report", b.title],
        ["Generated", b.generatedAt],
        ["Executive summary", b.summary],
        ["Scope", b.scope],
        ["Methodology", b.methodology],
        ...["Critical", "High", "Medium", "Low", "Info"].map((s) => [
          s + " findings",
          b.projects.flatMap((p) => p.findings).filter((f) => f.severity === s).length,
        ]),
      ],
    },
    perFinding("Comments", ["By", "At", "Message"], "comments", (c) => [c.by, c.at, c.text]),
    perFinding("History", ["Status", "By", "At"], "history", (h) => [h.status, h.by, h.at]),
    perFinding("Attachments", ["Name", "Bytes", "Uploaded by"], "files", (f) => [
      f.name,
      f.size,
      f.uploadedBy,
    ]),
    {
      name: "Assets",
      head: [
        "Project",
        "Name",
        "Type",
        "URL",
        "Environment",
        "Criticality",
        "Owner",
        "Stack",
        "Scope",
      ],
      rows: each((p) =>
        p.assets.map((a) => [
          a.name,
          a.type,
          a.url,
          a.env,
          a.criticality,
          a.owner,
          a.stack,
          a.scope,
        ]),
      ),
    },
    {
      name: "Members",
      head: ["Project", "Name", "Email", "Role"],
      rows: each((p) => p.members.map((m) => [m.name, m.email, m.role])),
    },
    {
      name: "Project rules",
      head: ["Project", "Setting", "Value"],
      rows: each((p) => ruleRows(p.rules)),
    },
    {
      name: "Custom roles",
      head: ["Project", "Role", "Permissions"],
      rows: each((p) => (p.roles || []).map((r) => [r.name, r.permissions])),
    },
    {
      name: "Invites",
      head: ["Project", "Email", "Role", "Status", "Expires", "Invited by"],
      rows: each((p) =>
        (p.invites || []).map((i) => [i.email, i.role, i.status, i.expiresAt, i.invitedBy]),
      ),
    },
    {
      name: "Notifications",
      head: ["Project", "Report", "Kind", "Read", "At", "Text"],
      rows: each((p) =>
        (p.notifications || []).map((n) => [n.report, n.kind, n.read, n.at, n.text]),
      ),
    },
    {
      name: "API keys",
      head: ["Project", "Name", "Prefix", "Created"],
      rows: each((p) => (p.apiKeys || []).map((k) => [k.name, k.prefix, k.createdAt])),
    },
    {
      name: "Webhooks",
      head: ["Project", "URL", "Events"],
      rows: each((p) => (p.webhooks || []).map((w) => [w.url, w.events])),
    },
    {
      name: "Audit log",
      head: ["Project", "At", "By", "Action", "Item"],
      rows: each((p) => p.audit.map((a) => [a.at, a.by, a.action, a.item])),
    },
  ];
}

const clean = (v) =>
  String(v ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
const esc = (v) =>
  clean(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const csvCell = (v) => {
  let s = String(v ?? "");
  if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replace(/"/g, '""')}"`;
};
const toCsv = (b) => {
  const { head, rows } = sheets(b)[0];
  return "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
};

const xmlNode = (tag, v) => {
  if (Array.isArray(v)) return `<${tag}>${v.map((x) => xmlNode("item", x)).join("")}</${tag}>`;
  if (v && typeof v === "object")
    return `<${tag}>${Object.entries(v)
      .map(([k, x]) => xmlNode(k, x))
      .join("")}</${tag}>`;
  return `<${tag}>${esc(v)}</${tag}>`;
};
const toXml = (b) => '<?xml version="1.0" encoding="UTF-8"?>\n' + xmlNode("report", b);

function blocks(b) {
  const out = [{ h: 1, text: b.title }, { p: `Generated ${b.generatedAt}` }];
  for (const [text, value] of [
    ["Executive summary", b.summary],
    ["Scope", b.scope],
    ["Methodology", b.methodology],
  ])
    if (value) out.push({ h: 2, text }, { p: value });
  const table = (head, rows) => rows.length && out.push({ table: { head, rows } });
  for (const p of b.projects) {
    if (!b.single) {
      out.push({ h: 2, text: p.name });
      if (p.description) out.push({ p: p.description });
      out.push({ h: 3, text: `Findings (${p.findings.length})` });
      table(
        ["ID", "Title", "Severity", "Status", "Assignee"],
        p.findings.map((f) => [f.id, f.title, f.severity, f.status, f.assignee]),
      );
    }
    for (const f of p.findings) {
      if (!b.single) out.push({ h: 3, text: `${f.id} ${f.title}` });
      table(
        ["Field", "Value"],
        SHORT.filter((x) => f[x[0]]).map(([k, label]) => [label, f[k]]),
      );
      for (const [k, label] of LONG)
        if (f[k])
          out.push(
            { h: 4, text: label },
            k === "poc" || k === "steps" ? { pre: f[k] } : { p: f[k] },
          );
      if (f.comments.length) {
        out.push({ h: 4, text: "Comments" });
        table(
          ["By", "At", "Message"],
          f.comments.map((c) => [c.by, c.at, c.text]),
        );
      }
      if (f.history.length) {
        out.push({ h: 4, text: "History" });
        table(
          ["Status", "By", "At"],
          f.history.map((h) => [h.status, h.by, h.at]),
        );
      }
      if (f.files.length) {
        out.push({ h: 4, text: "Attachments" });
        table(
          ["Name", "Bytes", "Uploaded by"],
          f.files.map((x) => [x.name, x.size, x.uploadedBy]),
        );
      }
    }
    if (p.assets.length) {
      out.push({ h: 3, text: "Assets" });
      table(
        ["Name", "Type", "URL", "Environment", "Criticality"],
        p.assets.map((a) => [a.name, a.type, a.url, a.env, a.criticality]),
      );
    }
    if (p.members.length) {
      out.push({ h: 3, text: "Members" });
      table(
        ["Name", "Email", "Role"],
        p.members.map((m) => [m.name, m.email, m.role]),
      );
    }
    if (!b.single) {
      const rr = ruleRows(p.rules);
      if (rr.length) {
        out.push({ h: 3, text: "Project rules and settings" });
        table(["Setting", "Value"], rr);
      }
      if (p.roles?.length) {
        out.push({ h: 3, text: "Custom roles" });
        table(
          ["Role", "Permissions"],
          p.roles.map((r) => [r.name, r.permissions]),
        );
      }
      if (p.invites?.length) {
        out.push({ h: 3, text: "Invites" });
        table(
          ["Email", "Role", "Status", "Expires"],
          p.invites.map((i) => [i.email, i.role, i.status, i.expiresAt]),
        );
      }
      if (p.notifications?.length) {
        out.push({ h: 3, text: "Notifications" });
        table(
          ["Report", "Kind", "At", "Text"],
          p.notifications.map((n) => [n.report, n.kind, n.at, n.text]),
        );
      }
    }
    if (p.audit.length) {
      out.push({ h: 3, text: "Audit log" });
      table(
        ["At", "By", "Action", "Item"],
        p.audit.map((a) => [a.at, a.by, a.action, a.item]),
      );
    }
  }
  return out;
}

const toHtml = (
  b,
) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(b.title)}</title>
<style>body{font:13px/1.6 system-ui,sans-serif;color:#111;max-width:900px;margin:24px auto;padding:0 16px}table{border-collapse:collapse;width:100%;margin:8px 0}td,th{border:1px solid #ccc;padding:5px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eee}p,td{white-space:pre-wrap}pre{background:#f4f4f4;padding:10px;white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body>
${blocks(b)
  .map((x) =>
    x.h
      ? `<h${x.h}>${esc(x.text)}</h${x.h}>`
      : x.p !== undefined
        ? `<p>${esc(x.p)}</p>`
        : x.pre !== undefined
          ? `<pre>${esc(x.pre)}</pre>`
          : `<table><tr>${x.table.head.map((c) => `<th>${esc(c)}</th>`).join("")}</tr>${x.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`,
  )
  .join("\n")}
</body></html>`;

const mdText = (v) => clean(v).replace(/</g, "&lt;");
// Backslashes first: a cell containing "\\|" must not escape the pipe we add,
// and a trailing backslash must not escape the closing pipe of the cell.
const mdCell = (v) => mdText(v).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const toMd = (b) =>
  blocks(b)
    .map((x) => {
      if (x.h) return `${"#".repeat(x.h)} ${mdCell(x.text)}`;
      if (x.p !== undefined) return mdText(x.p);
      if (x.pre !== undefined) {
        const fence = "`".repeat(
          Math.max(3, ...(x.pre.match(/`+/g) || []).map((s) => s.length + 1)),
        );
        return `${fence}\n${clean(x.pre)}\n${fence}`;
      }
      const row = (r) => `| ${r.map(mdCell).join(" | ")} |`;
      return [row(x.table.head), row(x.table.head.map(() => "---")), ...x.table.rows.map(row)].join(
        "\n",
      );
    })
    .join("\n\n");

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const rels = (list) =>
  `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join("")}</Relationships>`;
const types = (overrides) =>
  `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.map(([part, type]) => `<Override PartName="${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`).join("")}</Types>`;
const zipText = (files) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));

function toXlsx(b) {
  const list = sheets(b);
  const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const cell = (v, style) =>
    typeof v === "number"
      ? `<c s="${style}"><v>${v}</v></c>`
      : `<c s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(String(v ?? "").slice(0, 32767))}</t></is></c>`;
  const sheet = ({ head, rows }) =>
    `${XML}<worksheet xmlns="${NS}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${head.map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="24" customWidth="1"/>`).join("")}</cols><sheetData><row>${head.map((v) => cell(v, 1)).join("")}</row>${rows.map((r) => `<row>${r.map((v) => cell(v, 0)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  return zipText({
    "[Content_Types].xml": types([
      ["/xl/workbook.xml", "spreadsheetml.sheet.main"],
      ["/xl/styles.xml", "spreadsheetml.styles"],
      ...list.map((_, i) => [`/xl/worksheets/sheet${i + 1}.xml`, "spreadsheetml.worksheet"]),
    ]),
    "_rels/.rels": rels([["officeDocument", "xl/workbook.xml"]]),
    "xl/workbook.xml": `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${list.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": rels([
      ...list.map((_, i) => ["worksheet", `worksheets/sheet${i + 1}.xml`]),
      ["styles", "styles.xml"],
    ]),
    "xl/styles.xml": `${XML}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
    ...Object.fromEntries(list.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheet(s)])),
  });
}

function toDocx(b) {
  const run = (text, props = "") =>
    `<w:r><w:rPr>${props}</w:rPr>${clean(text)
      .split(/\r?\n/)
      .map((line) => `<w:t xml:space="preserve">${esc(line)}</w:t>`)
      .join("<w:br/>")}</w:r>`;
  const para = (text, props, pProps = "") =>
    `<w:p><w:pPr>${pProps}</w:pPr>${run(text, props)}</w:p>`;
  const border = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map((s) => `<w:${s} w:val="single" w:sz="4" w:color="BBBBBB"/>`)
    .join("");
  const table = ({ head, rows }) =>
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid>${head.map(() => `<w:gridCol w:w="${Math.floor(9000 / head.length)}"/>`).join("")}</w:tblGrid>${[head, ...rows].map((r, i) => `<w:tr>${r.map((c) => `<w:tc>${para(c, i ? '<w:sz w:val="18"/>' : '<w:b/><w:sz w:val="18"/>')}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl><w:p/>`;
  const size = { 1: 36, 2: 30, 3: 26, 4: 22 };
  const body = blocks(b)
    .map((x) =>
      x.h
        ? para(
            x.text,
            `<w:b/><w:sz w:val="${size[x.h]}"/>`,
            `<w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="${x.h - 1}"/>`,
          )
        : x.p !== undefined
          ? para(x.p, "")
          : x.pre !== undefined
            ? para(x.pre, '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas"/><w:sz w:val="18"/>')
            : table(x.table),
    )
    .join("");
  return zipText({
    "[Content_Types].xml": types([["/word/document.xml", "wordprocessingml.document.main"]]),
    "_rels/.rels": rels([["officeDocument", "word/document.xml"]]),
    "word/document.xml": `${XML}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>`,
  });
}

async function toPdf(b) {
  const pdfMake = (await import("pdfmake/build/pdfmake")).default;
  pdfMake.addVirtualFileSystem((await import("pdfmake/build/vfs_fonts")).default);
  const size = { 1: 18, 2: 15, 3: 12, 4: 10 };
  return pdfMake
    .createPdf({
      pageSize: "A4",
      defaultStyle: { fontSize: 9 },
      content: blocks(b).map((x) =>
        x.h
          ? { text: clean(x.text), fontSize: size[x.h], bold: true, margin: [0, 10, 0, 4] }
          : x.p !== undefined
            ? { text: clean(x.p), margin: [0, 0, 0, 4] }
            : x.pre !== undefined
              ? {
                  text: clean(x.pre),
                  preserveLeadingSpaces: true,
                  margin: [8, 0, 0, 6],
                  color: "#333333",
                }
              : {
                  table: {
                    headerRows: 1,
                    widths: x.table.head.map((_, i) =>
                      i === x.table.head.length - 1 || x.table.head[i] === "Title" ? "*" : "auto",
                    ),
                    body: [
                      x.table.head.map((c) => ({ text: c, bold: true })),
                      ...x.table.rows.map((r) => r.map((c) => clean(c))),
                    ],
                  },
                  layout: "lightHorizontalLines",
                  margin: [0, 0, 0, 8],
                },
      ),
    })
    .getBlob();
}

const BUILDERS = {
  pdf: toPdf,
  xlsx: toXlsx,
  docx: toDocx,
  csv: toCsv,
  json: (b) => JSON.stringify(b, null, 2),
  xml: toXml,
  html: toHtml,
  md: toMd,
};
const bytes = async (v) =>
  typeof v === "string"
    ? strToU8(v)
    : v instanceof Blob
      ? new Uint8Array(await v.arrayBuffer())
      : v;
const safeName = (s) =>
  clean(s)
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/^\.+/, "")
    .slice(0, 100) || "file";

export async function buildFile(format, bundle, fetchFile) {
  if (format !== "zip") return BUILDERS[format](bundle);
  const files = {};
  for (const [ext, build] of Object.entries(BUILDERS))
    files[`report.${ext}`] = await bytes(await build(bundle));
  for (const f of bundle.projects.flatMap((p) =>
    p.findings.flatMap((r) => r.files.map((x) => ({ ...x, ref: r.id, project: p.name }))),
  ))
    files[`attachments/${safeName(f.project)}/${f.ref}/${f.id}-${safeName(f.name)}`] = await bytes(
      await fetchFile(f),
    );

  const auditRows = bundle.auditLog?.length
    ? bundle.auditLog
    : bundle.projects.flatMap((p) => p.audit.map((a) => ({ project: p.name, ...a })));
  files["logs/audit-log.json"] = strToU8(JSON.stringify(auditRows, null, 2));
  files["logs/audit-log.csv"] = strToU8(
    "\uFEFF" +
      [
        ["At", "By", "Project", "Action", "Item"].join(","),
        ...auditRows.map((a) => [a.at, a.by, a.project, a.action, a.item].map(csvCell).join(",")),
      ].join("\r\n"),
  );
  files["backup/state.json"] = strToU8(JSON.stringify(bundle.state || {}, null, 2));
  files["manifest.json"] = strToU8(
    JSON.stringify(
      {
        title: bundle.title,
        generatedAt: bundle.generatedAt,
        generatedBy: bundle.generatedBy,
        contents: Object.keys(files).concat([
          "logs/audit-log.json",
          "logs/audit-log.csv",
          "backup/state.json",
          "manifest.json",
          "README.txt",
        ]),
        projects: bundle.projects.map((p) => ({
          name: p.name,
          findings: p.findings.length,
          assets: p.assets.length,
          members: p.members.length,
          auditEntries: p.audit.length,
        })),
        note: "Asset credential notes, invite tokens and API key secrets are excluded from every file in this archive.",
      },
      null,
      2,
    ),
  );
  files["README.txt"] = strToU8(
    `Mitigo export - ${bundle.title}\nGenerated ${bundle.generatedAt}${bundle.generatedBy ? ` by ${bundle.generatedBy.name} <${bundle.generatedBy.email}>` : ""}\n\nContents:\n- report.* - the report in every format (PDF, Excel, Word, CSV, JSON, XML, HTML, Markdown)\n- attachments/ - every finding attachment, by project and finding\n- logs/audit-log.json and .csv - the audit log\n- backup/state.json - complete snapshot of the data loaded for the exporting user (secrets redacted)\n- manifest.json - what is in here and per-project counts\n\nAsset credential notes, invite tokens and API key secrets are never included.\n`,
  );
  return zipSync(files);
}

export const fileName = (bundle, format) =>
  `${
    bundle.title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 80) || "report"
  }-${bundle.generatedAt.slice(0, 10)}.${format}`;
export const mimeOf = (format) => MIME[format];
