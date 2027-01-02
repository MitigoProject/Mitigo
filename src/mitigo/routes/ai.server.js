// AI assistance routes: draft remediation, technical impact and triage
// suggestions for a finding. Free providers only (Groq, Cloudflare Workers AI,
// Google Gemini, OpenRouter), key-optional and behind the SSRF guard.
//
// Registered from api.server.js the same way the storage routes are, so the
// route catalog, the endpoint sweep and the API-key allowlist all see them.
// Every route is account-scoped: it reads the caller's own profile and their
// own finding text, so there is no project membership to check and the sweep
// lists them as self-service routes.
//
// A suggestion is a proposal: nothing here writes to a report. The reporter
// reviews the patch and applies it.

import {
  AI_PROVIDERS,
  AI_TASK_IDS,
  aiStatusView,
  applySuggestion,
  buildChatRequest,
  chatText,
  providerFromEnv,
  providerFromKey,
} from "../ai.js";
import {
  buildGuidanceRequest,
  buildReportRequest,
  checkQuestionInput,
  checkReportInput,
  parseGuidance,
  parseReportDraft,
  reportContext,
  reportProposal,
  docsSearch,
  answerFromDocs,
} from "../ai-whole.js";
import { checkSuggestionInput } from "../ai.js";
import { decryptText, encryptText } from "../crypto.server.js";
import { ipIsBlocked, isIpLiteral, outboundUrlProblem } from "../netguard.js";

/**
 * Register the AI routes on the router in `ctx`.
 *
 * ctx = { on, q, T, one, fail, loadDns }
 */
export function registerAiRoutes(ctx) {
  const { on, q, T, one, fail, loadDns } = ctx;
  const encPass = () => process.env["MITIGO_ENCRYPTION_KEY"] || "";

  // The provider hosts are fixed, but the guard still runs on every call: the
  // deployment's DNS could be poisoned to a private range, and a separate call
  // time is where a changed answer is caught.
  const assertProviderUrl = async (provider) => {
    const problem = outboundUrlProblem(provider.url);
    if (problem) fail(400, problem);
    let host = "";
    try {
      host = new URL(provider.url).hostname.toLowerCase();
    } catch {
      fail(400, "The provider URL is not valid");
    }
    if (isIpLiteral(host)) return;
    const dns = await loadDns();
    if (!dns?.lookup) return;
    try {
      const addrs = await dns.lookup(host, { all: true, verbatim: true });
      for (const a of addrs || [])
        if (ipIsBlocked(a.address))
          fail(
            400,
            "The provider host resolves to a private or reserved address, which is blocked",
          );
    } catch (e) {
      if (e?.status) throw e;
    }
  };

  // One provider call, with the guards and the error mapping shared by every
  // AI route. `body` is the already-built chat request; the return value is
  // the assistant text (empty when the provider answered with a shape we do
  // not recognise).
  const providerText = async (provider, body) => {
    await assertProviderUrl(provider);
    const ctl = new AbortController();
    // A free provider answers a short draft in 1-4 seconds. Waiting 25s only
    // makes a dead endpoint look like a slow assistant: the reporter sits
    // watching three dots. 14s is long enough for a real answer on a busy
    // free tier and short enough to fail into the plain 504 message instead.
    const timer = setTimeout(() => ctl.abort(), 14000);
    try {
      const res = await fetch(provider.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + provider.key,
        },
        body: JSON.stringify(body),
        signal: ctl.signal,
      });
      if (!res.ok) {
        // The provider's own message body is deliberately NOT passed on. It can
        // carry the request (which holds the finding), a masked key, a quota
        // header or an internal host name, and the client has no use for it:
        // the status plus the provider's name is what a reporter can act on.
        // The body is dropped here rather than at the edge so no later edit can
        // start forwarding it again.
        await res.text().catch(() => "");
        if (res.status === 401 || res.status === 403)
          fail(503, provider.label + " refused the key - check it in Settings -> AI");
        if (res.status === 429)
          fail(429, provider.label + " free-tier limit reached - wait a minute and try again");
        fail(
          502,
          provider.label +
            " answered HTTP " +
            res.status +
            " - try again, or pick another provider in Settings -> AI",
        );
      }
      const json = await res.json().catch(() => null);
      return chatText(json);
    } catch (e) {
      if (e?.status) throw e;
      if (e?.name === "AbortError") fail(504, provider.label + " took too long - try again");
      // Same rule as above: a transport error message can name an internal host
      // or resolve to an address, so the client gets the provider's name only.
      fail(502, "Could not reach " + provider.label + " - try again in a moment");
    } finally {
      clearTimeout(timer);
    }
  };

  const callProvider = async (provider, taskId, finding) => {
    const body = buildChatRequest(taskId, finding, provider);
    if (!body) fail(400, "Unknown AI task");
    return providerText(provider, body);
  };

  // The account's AI settings live in profiles.prefs.ai with the key encrypted.
  // Read the row directly rather than through publicUser so the ciphertext
  // never reaches a response, and never spread prefs into a reply.
  const loadAiPrefs = async (userId) => {
    const row = await one(T("profiles").select("prefs").eq("id", userId));
    const ai = row?.prefs?.ai;
    return ai && typeof ai === "object" ? ai : {};
  };

  const saveAiPrefs = async (userId, ai) => {
    const row = await one(T("profiles").select("prefs").eq("id", userId));
    const prefs = { ...(row?.prefs || {}) };
    if (ai) prefs.ai = ai;
    else delete prefs.ai;
    await q(T("profiles").update({ prefs }).eq("id", userId));
  };

  const envFlags = () =>
    Object.fromEntries(
      Object.entries(AI_PROVIDERS).map(([id, p]) => [
        id,
        !!(process.env[p.env] && (!p.accountEnv || process.env[p.accountEnv])),
      ]),
    );

  // A per-request provider+key wins (the "try it without saving" path), then
  // the account's stored key, then the deployment's own key.
  const resolveProvider = async (user, b) => {
    const reqKey = String(b?.apiKey || "").trim();
    const reqProvider = String(b?.provider || "")
      .trim()
      .toLowerCase();
    if (reqKey && reqProvider) {
      const p = providerFromKey(reqProvider, reqKey, {
        model: String(b?.model || "").trim(),
        accountId: String(b?.accountId || "").trim(),
      });
      if (!p) fail(400, "Unknown AI provider");
      return p;
    }
    const stored = await loadAiPrefs(user.id);
    if (stored.keyEnc && stored.provider) {
      const key = decryptText(stored.keyEnc, encPass());
      if (key) {
        const p = providerFromKey(stored.provider, key, {
          model: stored.model || "",
          accountId: stored.accountId || "",
        });
        if (p) return p;
      }
    }
    return providerFromEnv(process.env);
  };

  on(
    "GET",
    "/api/ai/status",
    async ({ user }) => {
      const stored = await loadAiPrefs(user.id);
      const provider = await resolveProvider(user, {});
      return {
        ok: true,
        ...aiStatusView({
          provider,
          envFlags: envFlags(),
          stored: {
            hasKey: !!stored.keyEnc,
            provider: stored.provider || "",
            model: stored.model || "",
          },
        }),
      };
    },
    { selfService: true },
  );

  on(
    "POST",
    "/api/ai/suggest",
    async ({ user, body: b }) => {
      const taskId = String(b?.task || "").trim();
      if (!AI_TASK_IDS.includes(taskId)) fail(400, "Pick an AI task: " + AI_TASK_IDS.join(", "));
      const finding = b?.finding;
      if (!finding || typeof finding !== "object") fail(400, "Send the finding to work from");
      if (!String(finding.title || "").trim())
        fail(400, "Add a title to the finding before asking for a suggestion");
      // Migi's guard runs before the provider is chosen: a request that is
      // trying to override its instructions is refused with a plain message
      // rather than answered, and no key is touched.
      const guard = checkSuggestionInput(finding);
      if (!guard.ok) fail(400, guard.reason);
      const provider = await resolveProvider(user, b);
      if (!provider)
        fail(
          503,
          "AI is not configured on this deployment. Set GROQ_API_KEY (or another free provider key) on the server, or add your own free key in Settings -> AI.",
        );
      const reply = await callProvider(provider, taskId, finding);
      const out = applySuggestion(taskId, reply, finding, { force: !!b?.force });
      return {
        ok: true,
        task: taskId,
        provider: provider.label,
        model: provider.model,
        trainsOnFree: !!provider.trainsOnFree,
        ...out,
      };
    },
    { selfService: true },
  );

  on(
    "PATCH",
    "/api/me/ai-key",
    async ({ user, body: b }) => {
      const providerId = String(b?.provider || "")
        .trim()
        .toLowerCase();
      const apiKey = String(b?.apiKey || "").trim();
      if (!apiKey) fail(400, "Paste the provider's API key first");
      if (!AI_PROVIDERS[providerId]) fail(400, "Unknown AI provider");
      if (apiKey.length > 400) fail(400, "That key is too long");
      const accountId = String(b?.accountId || "")
        .trim()
        .slice(0, 80);
      if (AI_PROVIDERS[providerId].accountEnv && !accountId)
        fail(400, AI_PROVIDERS[providerId].label + " needs the account id as well as the token");
      if (!encPass())
        fail(503, "This deployment cannot store credentials: set MITIGO_ENCRYPTION_KEY");
      const ai = {
        provider: providerId,
        keyEnc: encryptText(apiKey, encPass()),
        model: String(b?.model || "")
          .trim()
          .slice(0, 80),
        accountId,
        savedAt: new Date().toISOString(),
      };
      await saveAiPrefs(user.id, ai);
      return {
        ok: true,
        ownKey: true,
        provider: AI_PROVIDERS[providerId].label,
        model: ai.model || AI_PROVIDERS[providerId].model,
      };
    },
    { selfService: true },
  );

  on(
    "DELETE",
    "/api/me/ai-key",
    async ({ user }) => {
      await saveAiPrefs(user.id, null);
      return { ok: true, ownKey: false };
    },
    { selfService: true },
  );

  // Draft a whole report from a one-line brief. Returns form fields for the
  // editor to show as a draft; nothing is written to a table here.
  on(
    "POST",
    "/api/ai/report",
    async ({ user, body: b }) => {
      const brief = String(b?.brief || "").trim();
      if (!brief) fail(400, "Describe the finding in a sentence or two first");
      if (brief.length > 4000) fail(400, "Keep the brief under 4000 characters");
      const template = String(b?.template || "");
      // The finding on the form, when the editor sends it: used to turn the
      // draft into fill-vs-propose and to keep the reporter's own title. It is
      // read, never written - this route has no database write in it at all.
      const existing = b?.finding && typeof b.finding === "object" ? reportContext(b.finding) : {};
      const guard = checkReportInput(brief, { template });
      if (!guard.ok) fail(400, guard.reason);
      const provider = await resolveProvider(user, b);
      if (!provider)
        fail(
          503,
          "AI is not configured on this deployment. Set GROQ_API_KEY (or another free provider key) on the server, or add your own free key in Settings -> AI.",
        );
      const body = buildReportRequest(brief, provider, { template });
      if (!body) fail(400, "Describe the finding in a sentence or two first");
      const reply = await providerText(provider, body);
      const out = parseReportDraft(reply, existing);
      const { fill, proposals } = reportProposal(out.draft, existing);
      return {
        ok: true,
        provider: provider.label,
        model: provider.model,
        trainsOnFree: !!provider.trainsOnFree,
        draft: out.draft,
        filled: out.filled,
        // `fill` is what would go into empty fields; `proposals` is every value
        // that would change one that already has text, shown as a diff for the
        // reporter to accept.
        fill,
        proposals,
      };
    },
    { selfService: true },
  );

  // Answer a "how do I..." question from the guide. With AI configured the
  // model reads the matching excerpts and cites them; with no key, or no
  // matching topic, the route answers from the guide directly.
  on(
    "POST",
    "/api/docs/ask",
    async ({ user, body: b }) => {
      const question = String(b?.question || "").trim();
      if (!question) fail(400, "Ask a question about Mitigo's docs");
      if (question.length > 1000) fail(400, "Keep the question under 1000 characters");
      const guard = checkQuestionInput(question);
      if (!guard.ok) fail(400, guard.reason);
      const provider = await resolveProvider(user, b);
      const topics = docsSearch(question);
      if (!topics.length) return { ok: true, ...answerFromDocs(question), noMatch: true };
      if (!provider) return { ok: true, ...answerFromDocs(question), configured: false };
      const body = buildGuidanceRequest(question, topics, provider);
      if (!body) return { ok: true, ...answerFromDocs(question) };
      const reply = await providerText(provider, body);
      const out = parseGuidance(reply, topics);
      if (!out.answer) return { ok: true, ...answerFromDocs(question), provider: provider.label };
      return {
        ok: true,
        ...out,
        docsOnly: false,
        provider: provider.label,
        model: provider.model,
        trainsOnFree: !!provider.trainsOnFree,
      };
    },
    { selfService: true },
  );

  return {};
}
