import React, { useEffect, useState } from "react";
import { useApp } from "./store.jsx";
import { Card, Btn, Sel, Table } from "./comps.jsx";
import { api } from "./api.js";
import { AI_TASKS, AI_TASK_IDS } from "./ai.js";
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

  if (!status)
    return <Card title={MIGI_NAME}>Checking what {MIGI_NAME} is configured with…</Card>;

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
        to draft remediation, impact and severity hints - the editor works exactly as before
        without it.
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
                <Btn kind="pri" onClick={apply} disabled={!fillKeys.length && !proposals.some((p) => accepted[p.key])}>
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
          placeholder={
            "Ask " + MIGI_NAME + " about the guide: how do I restore a deleted project?"
          }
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
