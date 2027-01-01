import React, { useEffect, useState } from "react";
import { useApp } from "./store.jsx";
import { Card, Btn, Sel, Table } from "./comps.jsx";
import { api } from "./api.js";
import { AI_TASKS, AI_TASK_IDS } from "./ai.js";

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

  if (!status) return <Card title="AI assistant">Checking what is configured…</Card>;

  return (
    <>
      <Card title="AI assistant">
        <p className="m" style={{ fontSize: 13, marginBottom: 10 }}>
          {status.configured ? (
            <>
              AI is on via <b>{status.provider}</b> ({status.model}). Suggestions are proposals: the
              editor shows them for review and only fills fields you apply.
            </>
          ) : (
            <>
              AI is off. Nothing in Mitigo sends your findings anywhere until a free provider key is
              configured on the server, or you add your own below{" "}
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
      </Card>
      <Card title={status.ownKey ? "Replace your AI key" : "Use your own free key"}>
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

  useEffect(() => {
    api
      .get("/api/ai/status")
      .then(setStatus)
      .catch(() => setStatus({ configured: false }));
  }, []);

  if (status && !status.configured) {
    return (
      <p className="m" style={{ fontSize: 12.5 }}>
        AI assistance is off. Add a free provider key in{" "}
        <a href="/settings?tab=ai">Settings → AI</a> to draft remediation, impact and severity hints
        - the editor works exactly as before without it.
      </p>
    );
  }

  const run = async (task) => {
    setBusyTask(task);
    setError("");
    setResult(null);
    try {
      const out = await api.post("/api/ai/suggest", { task, finding });
      setResult(out);
    } catch (e) {
      setError(e.message || "The AI request failed");
    } finally {
      setBusyTask("");
    }
  };

  const patch = result ? result.patch || {} : {};
  const proposals = result && Array.isArray(result.proposals) ? result.proposals : [];
  const fields = Object.keys(patch).filter((k) => k !== "summary");
  const summary = patch.summary || "";
  const hasSomething = fields.length > 0 || !!summary || proposals.length > 0;
  // Applying sends the filled fields plus every accepted proposal. Applying is
  // the one explicit place a value replaces what is on the form.
  const applyAll = () => {
    const out = { ...patch };
    delete out.summary;
    for (const p of proposals) out[p.key] = p.to;
    if (onApply) onApply(out);
  };

  return (
    <div className="ai-assist">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 8 }}>
        Ask a free AI model to draft a section from what you have written. It only proposes text -
        you review it and apply it. Fields that already have content are left untouched.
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
          {!!summary && <p style={{ fontSize: 13.5, marginTop: 6 }}>{summary}</p>}
          {proposals.map((p) => (
            <p key={p.key} style={{ fontSize: 13, marginTop: 8 }}>
              <b>{p.key}</b>{" "}
              {p.from ? (
                <>
                  <span className="m" style={{ textDecoration: "line-through" }}>
                    {p.from}
                  </span>{" "}
                  → <b>{p.to}</b>
                </>
              ) : (
                <b>{p.to}</b>
              )}
            </p>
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
              The model had nothing confident to add. Fill the field yourself, or add detail to the
              description and try again.
            </p>
          )}
          {!!(result.ignored || []).length && (
            <p className="m" style={{ fontSize: 12, marginTop: 6 }}>
              Left alone because they already have content: {result.ignored.join(", ")}.
            </p>
          )}
          {hasSomething && (
            <div className="row" style={{ marginTop: 8 }}>
              <Btn kind="pri" onClick={applyAll}>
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
