import React, { useEffect, useRef, useState } from "react";
import { useApp } from "./store.jsx";
import { Card, Btn, Sel, Table } from "./comps.jsx";
import { api } from "./api.js";
import { AI_TASKS, AI_TASK_IDS } from "./ai.js";
import { Icon } from "./icons.jsx";
import { MIGI_NAME, MIGI_TAGLINE, migiRulesSummary } from "./ai-guard.js";

// The status of the deployment's AI: which providers are available, whether
// this account has stored its own key, and the free-tier notes that matter
// before a prompt (which may hold client findings) leaves the deployment.
function useAiStatus() {
  const [status, setStatus] = useState(null);
  const load = () =>
    api
      .get("/api/ai/status")
      .then((s) => setStatus(s))
      .catch(() => setStatus({ configured: false, providers: [] }));
  useEffect(() => {
    load();
  }, []);
  return [status, load];
}

/** Settings → AI assistant: turn AI on with your own free key, and read the terms. */
export function AiSettingsCard() {
  const ctx = useApp();
  const [status, reload] = useAiStatus();
  const [provider, setProvider] = useState("groq");
  const [apiKey, setApiKey] = useState("");
  const [accountId, setAccountId] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const meta = (status?.providers || []).find((p) => p.id === provider) || null;

  const save = async () => {
    setBusy(true);
    try {
      await api.patch("/api/me/ai-key", { provider, apiKey, accountId, model });
      setApiKey("");
      await reload();
      ctx.say("AI key saved - it is encrypted and only sent to " + provider);
    } catch (e) {
      ctx.say(e.message || "Could not save the key", true);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setBusy(true);
    try {
      await api.del("/api/me/ai-key");
      await reload();
      ctx.say("AI key removed");
    } catch (e) {
      ctx.say(e.message || "Could not remove the key", true);
    } finally {
      setBusy(false);
    }
  };

  if (!status) return <Card title={MIGI_NAME}>Checking what {MIGI_NAME} is configured with…</Card>;

  return (
    <>
      <Card title={MIGI_TAGLINE}>
        <p className="m" style={{ fontSize: 13, marginBottom: 10 }}>
          {status.configured ? (
            <>
              <b>{MIGI_NAME}</b> is on via <b>{status.provider}</b> ({status.model}). It drafts
              report fields and answers questions about the guide. Everything it returns is a
              proposal: the editor shows it for review and only fills fields you apply.
            </>
          ) : (
            <>
              <b>{MIGI_NAME}</b> is off. Nothing in Mitigo sends your findings anywhere until a free
              provider key is configured on the server, or you add your own below{" "}
              {status.guestMode
                ? "(a guest workspace keeps the key in this browser)"
                : "(stored encrypted on your profile)"}
              .
            </>
          )}
        </p>
        {status.trainsOnFree && (
          <p style={{ fontSize: 13, color: "var(--amber, var(--red))", marginBottom: 10 }}>
            This provider’s free tier may use prompts to improve its products. Do not send
            client-confidential report text if that is not acceptable - pick Groq, Cloudflare or
            OpenRouter instead.
          </p>
        )}
        <Table
          cols={["Provider", "Free tier", "Trains on free prompts?", "What is sent"]}
          rows={(status.providers || []).map((p) => [
            <b key="n">{p.label}</b>,
            p.free,
            p.trainsOnFree ? "Possibly" : "No (per provider policy)",
            p.privacy,
          ])}
        />
        {!!(status.envProviders || []).length && (
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            Configured on this deployment: {status.envProviders.join(", ")}. A key of your own takes
            priority over it.
          </p>
        )}
        <div style={{ marginTop: 10 }}>
          <p style={{ fontSize: 12.5, fontWeight: 600 }}>What {MIGI_NAME} will not do</p>
          <ul className="m" style={{ fontSize: 12.5, margin: "6px 0 0 16px" }}>
            {migiRulesSummary().map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      </Card>
      <Card title={status.ownKey ? "Replace your key" : MIGI_NAME + ": use your own free key"}>
        <Sel
          label="Provider"
          value={provider}
          onChange={setProvider}
          options={(status.providers || []).map((p) => p.id + "|" + p.label)}
        />
        {meta?.needsAccount && (
          <label>
            Cloudflare account id
            <input
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              placeholder="The 32-character account id from dash.cloudflare.com"
            />
          </label>
        )}
        <label>
          API key
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={
              meta?.needsAccount ? "Workers AI token" : "Paste the key from the provider console"
            }
          />
        </label>
        <label>
          Model (optional - leave blank for the provider default)
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder={meta?.model || ""}
          />
        </label>
        <div className="row" style={{ marginTop: 8 }}>
          <Btn kind="pri" disabled={busy || !apiKey} onClick={save}>
            {busy ? "Saving…" : "Save key"}
          </Btn>
          {status.ownKey && (
            <Btn className="danger" disabled={busy} onClick={remove}>
              Remove my key
            </Btn>
          )}
        </div>
        <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
          {status.guestMode
            ? "Guest workspaces have no server, so the key lives in this browser only. It is sent to the provider and nowhere else."
            : "The key is encrypted at rest and never returned by the API. Only the server calls the provider; the browser never sees the key again."}
        </p>
      </Card>
    </>
  );
}

/** A short preview of a proposed value for the result box. */
function preview(value, max = 360) {
  const s = String(value ?? "").trim();
  return s.length > max ? s.slice(0, max) + "…" : s;
}

/**
 * The editor's AI strip. Three buttons, one per task; the result is shown
 * beside them with an Apply button. A proposal is never written into the
 * report form without the reporter pressing Apply, and a field that already
 * has text is left alone (the result says which fields it would fill).
 */
export function AiAssist({ finding, onApply }) {
  const ctx = useApp();
  const [busyTask, setBusyTask] = useState("");
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(null);
  const [accepted, setAccepted] = useState({});

  useEffect(() => {
    api
      .get("/api/ai/status")
      .then(setStatus)
      .catch(() => setStatus({ configured: false }));
  }, []);

  if (status && !status.configured) {
    return (
      <p className="m" style={{ fontSize: 12.5 }}>
        {MIGI_NAME} is off. Add a free provider key in <a href="/settings?tab=ai">Settings → AI</a>{" "}
        to draft remediation, impact and severity hints - the editor works exactly as before without
        it.
      </p>
    );
  }

  const run = async (task) => {
    setBusyTask(task);
    setError("");
    setResult(null);
    try {
      const out = await api.post("/api/ai/suggest", { task, finding });
      setAccepted({});
      setResult(out);
    } catch (e) {
      setError(e.message || MIGI_NAME + " could not answer that");
    } finally {
      setBusyTask("");
    }
  };

  const patch = result ? result.patch || {} : {};
  const proposals = result && Array.isArray(result.proposals) ? result.proposals : [];
  const fields = Object.keys(patch).filter((k) => k !== "summary");
  const summary = patch.summary || "";
  const hasSomething = fields.length > 0 || !!summary || proposals.length > 0;
  // Applying sends the filled fields plus only the proposals the reporter
  // ticked. Applying is the one explicit place a value replaces what is on the
  // form, and it still only touches the form - nothing is saved by it.
  const applyAll = () => {
    const out = { ...patch };
    delete out.summary;
    for (const p of proposals) if (accepted[p.key]) out[p.key] = p.to;
    if (onApply) onApply(out);
    setResult(null);
    setAccepted({});
  };

  return (
    <div className="ai-assist">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 8 }}>
        Ask <b>{MIGI_NAME}</b> to draft a section from what you have written. It only proposes text
        - you review it and apply it. Fields that already have content are left untouched; a
        suggestion for one of those is shown as a struck-through diff you can accept or ignore.
      </p>
      <div className="row" style={{ marginBottom: 8 }}>
        {AI_TASK_IDS.map((id) => (
          <Btn key={id} disabled={!!busyTask} onClick={() => run(id)}>
            {busyTask === id ? "Thinking…" : AI_TASKS[id].label}
          </Btn>
        ))}
      </div>
      {error && <p style={{ fontSize: 13, color: "var(--red)", marginBottom: 8 }}>{error}</p>}
      {result && (
        <div className="ai-result">
          <p className="m" style={{ fontSize: 12 }}>
            {result.provider} · {result.model}
            {result.trainsOnFree ? " · free tier may use prompts to improve its products" : ""}
          </p>
          {!!summary && (
            <p style={{ fontSize: 13.5, marginTop: 6 }}>
              {MIGI_NAME} says: {summary}
            </p>
          )}
          {proposals.map((p) => (
            <div key={p.key} style={{ marginTop: 10 }}>
              <label className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                <input
                  type="checkbox"
                  checked={!!accepted[p.key]}
                  onChange={() => setAccepted((o) => ({ ...o, [p.key]: !o[p.key] }))}
                  aria-label={"Accept the change to " + p.key}
                />
                <span>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>{p.key}</span>{" "}
                  <span className="m" style={{ fontSize: 12.5 }}>
                    already written - accept to replace it
                  </span>
                  <span
                    className="m"
                    style={{
                      display: "block",
                      fontSize: 13,
                      textDecoration: "line-through",
                      whiteSpace: "pre-wrap",
                    }}
                  >
                    {preview(p.from, 400)}
                  </span>
                  <span style={{ display: "block", fontSize: 13, whiteSpace: "pre-wrap" }}>
                    {preview(p.to, 400)}
                  </span>
                </span>
              </label>
            </div>
          ))}
          {fields.map((k) => (
            <div key={k} style={{ marginTop: 8 }}>
              <p style={{ fontSize: 12.5, fontWeight: 600 }}>{k}</p>
              <p className="m" style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>
                {preview(patch[k], 600)}
              </p>
            </div>
          ))}
          {!hasSomething && (
            <p className="m" style={{ fontSize: 13, marginTop: 6 }}>
              {MIGI_NAME} had nothing confident to add. Fill the field yourself, or add detail to
              the description and try again.
            </p>
          )}
          {!!(result.ignored || []).length && (
            <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
              Left alone because they already have content: {result.ignored.join(", ")}.
            </p>
          )}
          {hasSomething && (
            <div className="row" style={{ marginTop: 8 }}>
              <Btn
                kind="pri"
                onClick={applyAll}
                disabled={!fields.length && !proposals.some((p) => accepted[p.key])}
              >
                Apply to the form
              </Btn>
              <Btn onClick={() => setResult(null)}>Dismiss</Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Whole-report drafting. One short brief in, a full set of form fields out,
 * shown as a draft the reporter reviews. Applying is a single explicit button
 * and merges the draft into the form; nothing is saved until the reporter
 * presses Submit, and nothing here writes to a table.
 */
export function AiDraftCard({ onApply, template, finding, busy: busyOuter }) {
  const [brief, setBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState({});

  const run = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      // The finding on the form travels with the request so Migi can split its
      // answer into "fills an empty field" and "would change this value". It is
      // read only: nothing is written by this call, and nothing reaches the
      // report until the reporter presses Submit.
      const out = await api.post("/api/ai/report", { brief, template, finding });
      setAccepted({});
      setResult(out);
    } catch (e) {
      setError(e.message || MIGI_NAME + " could not answer that");
    } finally {
      setBusy(false);
    }
  };

  const fill = result?.fill || {};
  const proposals = result && Array.isArray(result.proposals) ? result.proposals : [];
  const fillKeys = Object.keys(fill);
  const hasSomething = fillKeys.length > 0 || proposals.length > 0;

  // Applying hands the form only what was accepted: the empty-field fills plus
  // whichever diffs the reporter ticked. Nothing here writes to a table.
  const apply = () => {
    if (!onApply) return;
    const out = { ...fill };
    for (const p of proposals) if (accepted[p.key]) out[p.key] = p.to;
    if (Object.keys(out).length) onApply(out);
    setResult(null);
    setAccepted({});
  };
  const toggle = (key) => setAccepted((o) => ({ ...o, [key]: !o[key] }));

  return (
    <div className="ai-assist">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 8 }}>
        <b>{MIGI_NAME}</b> writes the report from whatever you paste: a Burp request, a curl
        command, a terminal transcript, or a sentence describing the bug. It fills the form only
        when you press Apply, only fills fields that are empty, and shows any change to a field you
        have already written as a struck-through diff for you to accept. It never renames the
        finding and never saves anything - press Submit when the report reads right.
      </p>
      <label>
        Brief or pasted proof of concept
        <textarea
          rows={6}
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          placeholder={
            "An IDOR on GET /api/orders/:id - any signed-in user can read another tenant's order by changing the id\n\n" +
            "Paste a Burp request, a curl command or a terminal transcript here and Migi will turn it into the report."
          }
        />
      </label>
      <div className="row" style={{ marginTop: 8 }}>
        <Btn kind="pri" disabled={busy || !!busyOuter || !brief.trim()} onClick={run}>
          {busy ? "Writing…" : "Ask " + MIGI_NAME + " to write the report"}
        </Btn>
      </div>
      {error && (
        <p style={{ fontSize: 13, color: "var(--red)", marginTop: 8 }} role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="ai-result" style={{ marginTop: 10 }}>
          <p className="m" style={{ fontSize: 12 }}>
            {MIGI_NAME} · {result.provider} · {result.model}
            {result.trainsOnFree ? " · free tier may use prompts to improve its products" : ""}
          </p>
          {hasSomething ? (
            <>
              {fillKeys.map((k) => (
                <div key={k} style={{ marginTop: 8 }}>
                  <p style={{ fontSize: 12.5, fontWeight: 600 }}>{k} (empty - will be filled)</p>
                  <p className="m" style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>
                    {preview(fill[k], 600)}
                  </p>
                </div>
              ))}
              {proposals.map((p) => (
                <div key={p.key} style={{ marginTop: 10 }}>
                  <label className="row" style={{ gap: 8, alignItems: "flex-start" }}>
                    <input
                      type="checkbox"
                      checked={!!accepted[p.key]}
                      onChange={() => toggle(p.key)}
                      aria-label={"Accept the change to " + p.key}
                    />
                    <span>
                      <span style={{ fontSize: 12.5, fontWeight: 600 }}>{p.key}</span>{" "}
                      <span className="m" style={{ fontSize: 12.5 }}>
                        already written - accept to replace it
                      </span>
                      <span
                        className="m"
                        style={{
                          display: "block",
                          fontSize: 13,
                          textDecoration: "line-through",
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {preview(p.from, 400)}
                      </span>
                      <span style={{ display: "block", fontSize: 13, whiteSpace: "pre-wrap" }}>
                        {preview(p.to, 400)}
                      </span>
                    </span>
                  </label>
                </div>
              ))}
              {!!(result.ignored || []).length && (
                <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                  Left alone: {result.ignored.join(", ")}. {MIGI_NAME} will not rename a finding
                  that already has a title.
                </p>
              )}
              <div className="row" style={{ marginTop: 10 }}>
                <Btn
                  kind="pri"
                  onClick={apply}
                  disabled={!fillKeys.length && !proposals.some((p) => accepted[p.key])}
                >
                  Apply to the form
                </Btn>
                <Btn onClick={() => setResult(null)}>Dismiss</Btn>
              </div>
              <p className="m" style={{ fontSize: 11.5, marginTop: 6 }}>
                Nothing is saved by applying - the report is still a draft until you press Submit.
              </p>
            </>
          ) : (
            <p className="m" style={{ fontSize: 13, marginTop: 6 }}>
              {MIGI_NAME} did not return a usable draft from that. Paste a little more of the
              request or the transcript and try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Docs Q&A. The guide ships with the app, so this answers "how do I..." from
 * the same topics the Guide page shows, and cites the topics it used. With no
 * AI key configured it still returns the matching guide topics.
 */
export function DocsAsk() {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");

  const ask = async () => {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const out = await api.post("/api/docs/ask", { question });
      setResult(out);
    } catch (e) {
      setError(e.message || "Could not answer that");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="guide-ask">
      <div className="row">
        <input
          aria-label={"Ask " + MIGI_NAME}
          placeholder={"Ask " + MIGI_NAME + " about the guide: how do I restore a deleted project?"}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && question.trim() && !busy) ask();
          }}
        />
        <Btn kind="pri" disabled={busy || !question.trim()} onClick={ask}>
          {busy ? "Looking…" : "Ask " + MIGI_NAME}
        </Btn>
      </div>
      {error && (
        <p style={{ fontSize: 13, color: "var(--red)", marginTop: 8 }} role="alert">
          {error}
        </p>
      )}
      {result && (
        <div className="guide-ask-result">
          {result.answer && <p style={{ fontSize: 13.5, marginTop: 8 }}>{result.answer}</p>}
          {!!(result.excerpts || []).length && (
            <div style={{ marginTop: 8 }}>
              {result.excerpts.map((x) => (
                <p key={x.slug} className="m" style={{ fontSize: 13, marginTop: 6 }}>
                  <b>{x.title}</b> - {x.text}
                </p>
              ))}
            </div>
          )}
          {result.docsOnly && (
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              {result.noMatch
                ? "No guide topic matched that wording. Try a word from the sidebar."
                : MIGI_NAME +
                  " is not configured, so this is the matching guide topics rather than a written answer."}
            </p>
          )}
          {!!(result.sources || []).length && (
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              Read:{" "}
              {result.sources.map((s, i) => (
                <span key={s.slug}>
                  {i ? ", " : ""}
                  <a href={"/docs#" + s.slug}>{s.title}</a>
                </span>
              ))}
            </p>
          )}
          {result.provider && (
            <p className="m" style={{ fontSize: 11.5, marginTop: 6 }}>
              {MIGI_NAME} · {result.provider} · {result.model}
              {result.trainsOnFree ? " · free tier may use prompts to improve its products" : ""}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/* Migi in the corner: one conversation, in a drawer that slides in from the
   right on a desktop and up from the bottom on a phone.

   What Migi is asked is worked out from the question itself, so the dock shows
   one box and no mode switch:

     * a question (ends in "?", or opens with how / what / where / why / can /
       does / is / do / which / when / who) is answered from the shipped guide
       through POST /api/docs/ask;
     * anything else - a Burp request, a curl line, a terminal transcript, a
       sentence about a bug - is treated as a brief and drafted into report
       fields through POST /api/ai/report.

   Both routes already existed: no new endpoint, no database write, no form out
   here. Applying a draft is still the editor's job, and the suggested title
   stays out of the copied text unless the reporter ticks the box, because this
   panel cannot see a title that already exists on a report. */

const MIGI_GREETING =
  "How can I help? Ask me about Mitigo - projects, reports, access, backups, the API - " +
  "or paste a Burp request, a curl line or a terminal transcript and I will draft the report fields.";

const MIGI_STARTERS = [
  "How do I restore a deleted project?",
  "What does Migi send to the provider?",
  "How do I add a member with a custom role?",
  "How do I export a project report?",
];

/** A question rather than a pasted proof of concept. Kept deliberately simple:
 *  the only cost of guessing wrong is which of two read-only routes is called,
 *  and both answers say what they did. */
export function looksLikeQuestion(text) {
  const t = String(text || "").trim();
  if (!t) return false;
  if (t.includes("?")) return true;
  if (t.length > 220) return false;
  return /^(how|what|where|why|can|does|do|is|are|which|when|who|could|should|tell me|explain|help)\b/i.test(
    t,
  );
}

// Answering a guide question is the slowest thing Migi does when a provider is
// configured: the question is matched against the shipped docs, the excerpts go
// to the model, and the reply has to be parsed before anything appears. Two
// things keep that off the critical path:
//
//   * the matching topics are already in the bundle, so a repeated question is
//     answered from the cache rather than the provider again;
//   * when the provider is slow or unreachable the guide answer still arrives,
//     so the call is raced against a deadline instead of left hanging.
let MIGI_STATUS_CACHE = null;
const ANSWER_CACHE = new Map();
const CACHE_MAX = 40;
/** How long a provider answer may take before the guide answer is shown. */
const MIGI_ASK_SEC = 9;

/** The docs-only answer for a question, computed locally with the same
 *  function the route uses, so a slow provider never leaves the reporter
 *  watching three dots. */
async function docsAnswerNow(question) {
  try {
    const m = await import("./ai-whole.js");
    return m.answerFromDocs(question);
  } catch {
    return null;
  }
}

const answerKey = (question) =>
  String(question || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

function cacheAnswer(question, out) {
  const k = answerKey(question);
  if (!k) return;
  ANSWER_CACHE.set(k, out);
  if (ANSWER_CACHE.size > CACHE_MAX) ANSWER_CACHE.delete(ANSWER_CACHE.keys().next().value);
}

function cachedAnswer(question) {
  return ANSWER_CACHE.get(answerKey(question)) || null;
}

/** Copy text, with a fallback for a browser that refuses the async clipboard. */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return !!ok;
    } catch {
      return false;
    }
  }
}

/**
 * The Migi drawer. `open` slides it in; the button in the corner is the only
 * way in and the X, Escape or a tap on the page closes it.
 */
export function MigiPanel({ open, onToggle, page }) {
  const ctx = useApp();
  const [status, setStatus] = useState(() => MIGI_STATUS_CACHE);
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [copyTitle, setCopyTitle] = useState(false);
  const [copiedId, setCopiedId] = useState("");
  const bodyRef = useRef(null);
  const inputRef = useRef(null);
  const nextId = useRef(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    api
      .get("/api/ai/status")
      .then((s) => {
        if (!live) return;
        MIGI_STATUS_CACHE = s;
        setStatus(s);
      })
      .catch(() => live && setStatus({ configured: false, providers: [] }));
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current && inputRef.current.focus(), 220);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
  }, [messages, busy]);

  const push = (msg) => {
    const id = "m" + ++nextId.current;
    setMessages((list) => [...list, { id, ...msg }]);
    return id;
  };

  const send = async (raw) => {
    const text = String(raw ?? draft).trim();
    if (!text || busy) return;
    setDraft("");
    push({ role: "you", text });
    setBusy(true);
    const question = looksLikeQuestion(text);
    try {
      if (question) {
        const hit = cachedAnswer(text);
        const out =
          hit ||
          (await Promise.race([
            api.post("/api/docs/ask", { question: text }).catch((e) => ({ __error: e })),
            new Promise((resolve) =>
              setTimeout(async () => {
                const local = await docsAnswerNow(text);
                resolve(local ? { ...local, slow: true } : null);
              }, MIGI_ASK_SEC * 1000),
            ),
          ]));
        if (out && out.__error) throw out.__error;
        if (out && out.slow) {
          // Show the guide answer now; keep the provider's reply for next time.
          api
            .post("/api/docs/ask", { question: text })
            .then((later) => {
              if (later && (later.answer || later.docsOnly)) cacheAnswer(text, later);
            })
            .catch(() => {});
        } else if (out) cacheAnswer(text, out);
        push({
          role: "migi",
          kind: "answer",
          answer: out?.answer || "",
          excerpts: out?.excerpts || [],
          sources: out?.sources || [],
          docsOnly: !!out?.docsOnly || !!out?.slow,
          noMatch: !!out?.noMatch,
          slow: !!out?.slow,
          provider: out?.provider || "",
          model: out?.model || "",
        });
      } else {
        const out = await api.post("/api/ai/report", { brief: text });
        push({
          role: "migi",
          kind: "draft",
          fill: out.fill || {},
          proposals: out.proposals || [],
          provider: out.provider || "",
          model: out.model || "",
          trainsOnFree: !!out.trainsOnFree,
        });
      }
    } catch (e) {
      push({
        role: "migi",
        kind: "error",
        text: e.message || MIGI_NAME + " could not answer that",
      });
    } finally {
      setBusy(false);
    }
  };

  // What one draft message would put on the clipboard, as a labelled value per
  // field. `fill` is a field that was empty; `proposals` is a field that would
  // replace written text, shown as the new value. The title is only included
  // when the reporter ticked the box.
  const draftRows = (msg) => {
    const rows = [];
    const put = (key, value) => {
      const v = String(value ?? "").trim();
      if (v) rows.push([key, v]);
    };
    for (const k of Object.keys(msg.fill || {})) {
      if (k === "title" && !copyTitle) continue;
      put(k, msg.fill[k]);
    }
    for (const p of msg.proposals || []) {
      if (p.key === "title" && !copyTitle) continue;
      put(p.key, p.to);
    }
    return rows;
  };

  const copyDraft = async (msg) => {
    const rows = draftRows(msg);
    if (!rows.length) return;
    const ok = await copyText(rows.map(([k, v]) => k + ": " + v).join("\n\n"));
    if (ok) {
      setCopiedId(msg.id);
      ctx.say(
        MIGI_NAME +
          " copied " +
          rows.length +
          " field" +
          (rows.length === 1 ? "" : "s") +
          " - paste into the report editor",
      );
    } else {
      ctx.say("Could not use the clipboard - select the text and copy it", true);
    }
  };

  const close = () => onToggle(false);
  const stateLabel = !status
    ? "checking…"
    : status.configured
      ? status.provider + " · " + status.model
      : status.guestMode
        ? "guest - no key"
        : "off - no key";

  return (
    <>
      {open && (
        <button
          type="button"
          className="migi-scrim"
          aria-label={"Close " + MIGI_NAME}
          onClick={close}
        />
      )}
      <button
        type="button"
        className={"migi-fab" + (open ? " on" : "")}
        aria-expanded={open}
        aria-controls="migi-panel"
        aria-label={open ? "Close " + MIGI_NAME : "Open " + MIGI_NAME + ", the assistant"}
        onClick={() => onToggle(!open)}
      >
        <Icon name={open ? "close" : "sparkles"} size={18} />
        <span className="migi-fab-label">{open ? "Close" : MIGI_NAME}</span>
      </button>

      <aside
        id="migi-panel"
        className={"migi-drawer" + (open ? " on" : "")}
        role="dialog"
        aria-modal="false"
        aria-label={MIGI_NAME + ", the assistant"}
        aria-hidden={!open}
      >
        <header className="migi-head">
          <span className="migi-title">
            <Icon name="sparkles" size={16} /> {MIGI_NAME}
          </span>
          <span className="migi-state">{stateLabel}</span>
          <button
            type="button"
            className="migi-x"
            aria-label={"Close " + MIGI_NAME}
            onClick={close}
          >
            <Icon name="close" size={15} />
          </button>
        </header>

        <div className="migi-body" ref={bodyRef} role="log" aria-live="polite">
          {!messages.length && (
            <div className="migi-hello">
              <p className="migi-greet">{MIGI_GREETING}</p>
              <div className="migi-starters">
                {MIGI_STARTERS.map((q) => (
                  <button key={q} type="button" className="migi-chip" onClick={() => send(q)}>
                    {q}
                  </button>
                ))}
              </div>
              {status && !status.configured && (
                <p className="m" style={{ fontSize: 12, marginTop: 12 }}>
                  {MIGI_NAME} is off, so guide questions are answered from the shipped docs and a
                  pasted proof of concept is refused with a plain message.{" "}
                  <a href="/settings?tab=ai" onClick={close}>
                    Add a free key in Settings → AI
                  </a>
                  .
                </p>
              )}
            </div>
          )}

          {messages.map((msg) =>
            msg.role === "you" ? (
              <div key={msg.id} className="migi-msg you">
                <p>{msg.text}</p>
              </div>
            ) : (
              <div key={msg.id} className="migi-msg migi">
                {msg.kind === "error" && (
                  <p className="migi-err" role="alert">
                    {msg.text}
                  </p>
                )}

                {msg.kind === "answer" && (
                  <>
                    {msg.answer && <p style={{ whiteSpace: "pre-wrap" }}>{msg.answer}</p>}
                    {!msg.answer &&
                      (msg.excerpts || []).map((x) => (
                        <p key={x.slug} className="m" style={{ marginTop: 6 }}>
                          <b>{x.title}</b> - {x.text}
                        </p>
                      ))}
                    {msg.docsOnly && (
                      <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
                        {msg.noMatch
                          ? "No guide topic matched that wording. Try a word from the guide sidebar."
                          : msg.slow
                            ? "The model took too long, so this is the matching guide topics straight away."
                            : MIGI_NAME +
                              " is not configured, so this is the matching guide topics rather than a written answer."}
                      </p>
                    )}
                    {!!(msg.sources || []).length && (
                      <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
                        Read:{" "}
                        {msg.sources.map((s, i) => (
                          <span key={s.slug}>
                            {i ? ", " : ""}
                            <a href={"/docs#" + s.slug} onClick={close}>
                              {s.title}
                            </a>
                          </span>
                        ))}
                      </p>
                    )}
                    <p className="migi-src">
                      {msg.provider
                        ? MIGI_NAME + " · " + msg.provider + " · " + msg.model
                        : "Answered from the shipped guide, no provider call"}
                    </p>
                  </>
                )}

                {msg.kind === "draft" &&
                  (() => {
                    const rows = draftRows(msg);
                    if (!rows.length)
                      return (
                        <p className="m">
                          {MIGI_NAME} did not return a usable draft from that. Paste a little more
                          of the request and try again.
                        </p>
                      );
                    return (
                      <>
                        {rows.map(([k, v]) => (
                          <div key={k} className="migi-field">
                            <p className="migi-field-k">
                              {k}
                              {(msg.fill || {})[k] === undefined
                                ? " (replaces what you wrote)"
                                : ""}
                            </p>
                            <p className="m" style={{ whiteSpace: "pre-wrap" }}>
                              {preview(v, 600)}
                            </p>
                          </div>
                        ))}
                        <label className="migi-check">
                          <input
                            type="checkbox"
                            checked={copyTitle}
                            onChange={() => setCopyTitle((v) => !v)}
                            aria-label="Include the suggested title"
                          />
                          <span className="m">include the suggested title</span>
                        </label>
                        <div className="row" style={{ marginTop: 8, gap: 8 }}>
                          <button
                            type="button"
                            className="migi-copy"
                            onClick={() => copyDraft(msg)}
                          >
                            {copiedId === msg.id ? "Copied" : "Copy fields"}
                          </button>
                          <span className="m" style={{ fontSize: 11.5 }}>
                            paste them into the report editor
                          </span>
                        </div>
                        <p className="migi-src">
                          {MIGI_NAME} · {msg.provider} · {msg.model}
                          {msg.trainsOnFree
                            ? " · free tier may use prompts to improve its products"
                            : ""}
                        </p>
                      </>
                    );
                  })()}
              </div>
            ),
          )}

          {busy && (
            <div className="migi-msg migi typing">
              <p className="migi-typing" aria-label={MIGI_NAME + " is thinking"}>
                <span />
                <span />
                <span />
              </p>
            </div>
          )}
        </div>

        <form
          className="migi-dock"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <textarea
            ref={inputRef}
            rows={1}
            aria-label={"Message " + MIGI_NAME}
            value={draft}
            placeholder={"Ask " + MIGI_NAME + " anything about Mitigo, or paste a proof of concept"}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
          <button type="submit" className="migi-send" disabled={busy || !draft.trim()}>
            {busy ? "…" : "Send"}
          </button>
        </form>
        <footer className="migi-foot">
          <span className="m">{MIGI_NAME} only proposes text - nothing is saved from here.</span>
          <a href="/settings?tab=ai" onClick={close}>
            Settings → AI assistant
          </a>
        </footer>
      </aside>
    </>
  );
}
