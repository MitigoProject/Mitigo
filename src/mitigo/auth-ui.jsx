import React, { useEffect, useState } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "./store.jsx";
import { Card, F, Btn } from "./comps.jsx";
import { GUEST_LIMITS } from "./guest.js";

export const safeNext = (n) =>
  typeof n === "string" &&
  n.startsWith("/") &&
  !n.startsWith("//") &&
  !n.includes("\\") &&
  !/^\/(login|auth)(\/|\?|$)/.test(n)
    ? n
    : "";
const NEXT_KEY = "mitigo-next";
export const rememberNext = (n) => {
  try {
    sessionStorage.setItem(NEXT_KEY, safeNext(n));
  } catch {}
};
export const homeDestination = (prefs, projectIds, next) => {
  const kept = safeNext(next);
  if (kept) return kept;
  const hp = prefs?.homeProjectId;
  if (hp && (projectIds || []).includes(hp)) return "/overview/" + hp;
  return "/dashboard";
};
const storedNext = () => {
  try {
    return safeNext(sessionStorage.getItem(NEXT_KEY));
  } catch {
    return "";
  }
};

export const Skeleton = ({ label = "Loading…" }) => (
  <div aria-busy="true" style={{ maxWidth: 560, margin: "12vh auto 0", display: "grid", gap: 12 }}>
    <span className="sr-only">{label}</span>
    <div className="skel" style={{ height: 36, width: "50%" }} />
    <div className="skel" style={{ height: 160 }} />
  </div>
);

export const Retry = ({ title = "Something went wrong", note, onRetry, cta = "Try again" }) => (
  <div style={{ maxWidth: 460, margin: "10vh auto 0" }}>
    <Card title={title}>
      <p className="m" role="alert" style={{ marginBottom: 14 }}>
        {note}
      </p>
      <button className="pri" onClick={onRetry}>
        {cta}
      </button>
    </Card>
  </div>
);

const MARK_LETTER = {
  github: "G",
  gitlab: "G",
  bitbucket: "B",
  apple: "",
  linkedin: "in",
  discord: "D",
  facebook: "f",
  twitch: "T",
  twitter: "X",
  slack: "S",
  spotify: "S",
  notion: "N",
  kakao: "K",
  keycloak: "K",
  zoom: "Z",
  workos: "W",
  figma: "F",
};
const Mark = ({ id }) => {
  if (id === "google") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
      </svg>
    );
  }
  if (id === "microsoft") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z" />
      </svg>
    );
  }
  if (id === "github") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
      </svg>
    );
  }
  // No brand logos for the long tail: a small letter badge keeps the button
  // recognisable without shipping trademarked artwork we cannot verify.
  const letter = MARK_LETTER[id] ?? "?";
  return (
    <span
      aria-hidden="true"
      className="provider-mark"
      style={{
        display: "inline-flex",
        width: 17,
        height: 17,
        alignItems: "center",
        justifyContent: "center",
        fontSize: 11,
        fontWeight: 700,
        lineHeight: 1,
      }}
    >
      {letter}
    </span>
  );
};
// Every provider Supabase Auth can switch on. `id` is what the API and the
// login page use; `identity` is the provider name Supabase stores on
// user.identities and expects in signInWithOAuth. The page renders whatever
// /api/auth/providers says is enabled, so adding a provider in the Supabase
// dashboard is enough - no code change.
export const PROVIDERS = [
  { id: "google", identity: "google", name: "Google" },
  { id: "microsoft", identity: "azure", name: "Microsoft" },
  { id: "github", identity: "github", name: "GitHub" },
  { id: "gitlab", identity: "gitlab", name: "GitLab" },
  { id: "bitbucket", identity: "bitbucket", name: "Bitbucket" },
  { id: "apple", identity: "apple", name: "Apple" },
  { id: "linkedin", identity: "linkedin_oidc", name: "LinkedIn" },
  { id: "discord", identity: "discord", name: "Discord" },
  { id: "facebook", identity: "facebook", name: "Facebook" },
  { id: "twitch", identity: "twitch", name: "Twitch" },
  { id: "twitter", identity: "twitter", name: "X (Twitter)" },
  { id: "slack", identity: "slack_oidc", name: "Slack" },
  { id: "spotify", identity: "spotify", name: "Spotify" },
  { id: "notion", identity: "notion", name: "Notion" },
  { id: "kakao", identity: "kakao", name: "Kakao" },
  { id: "keycloak", identity: "keycloak", name: "Keycloak" },
  { id: "zoom", identity: "zoom", name: "Zoom" },
  { id: "workos", identity: "workos", name: "WorkOS" },
  { id: "figma", identity: "figma", name: "Figma" },
];
// Email sign-in has two shapes. Magic links work on every project. A 6-digit
// code only arrives when the Supabase templates include {{ .Token }}, which
// needs custom SMTP on Free-plan projects created after 2026-06-03 - so the
// code button stays hidden until the API reports codeFlow: true
// (MITIGO_AUTH_CODE_FLOW=1 after SMTP + templates are set up).
export const codeFlowEnabled = (status) => status?.codeFlow === true;

// Ask the Supabase project which providers are switched on. A provider that
// is off answers "provider is not enabled" only after the user clicks, so the
// login page must not offer it up front. Falls back to email-only on error.
export const fetchAuthProviders = async () => {
  try {
    const r = await fetch("/api/auth/providers");
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
};
export const enabledProviders = (status) => {
  if (!status) return [];
  const ids =
    Array.isArray(status.oauth) && status.oauth.length
      ? new Set(status.oauth)
      : new Set(PROVIDERS.filter((p) => status[p.id] === true).map((p) => p.id));
  return PROVIDERS.filter((p) => ids.has(p.id));
};

const describe = (msg = "") => {
  const m = msg.toLowerCase();
  if (m.includes("cancel") || m.includes("access_denied") || m.includes("denied"))
    return "Sign-in was cancelled. You can try again.";
  if (m.includes("popup"))
    return "Your browser blocked the sign-in window. Allow pop-ups for this site and try again.";
  if (m.includes("already") && (m.includes("registered") || m.includes("exists")))
    return "This email is already registered with another sign-in method. Use that method, or the email sign-in option, then connect the provider in Settings.";
  if (m.includes("not enabled"))
    return "This sign-in provider is not configured yet. In Supabase Dashboard > Authentication > Providers, enable it and add the provider client ID and secret (see deployment.md).";
  if (m.includes("cookie") || m.includes("storage"))
    return "Your browser is blocking cookies or site storage. Allow them for this site and try again.";
  return msg || "Sign-in failed. Please try again.";
};

export function ProviderButton({ provider, onError, label }) {
  const [busy, setBusy] = useState(false);
  const click = async () => {
    setBusy(true);
    onError("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: provider.identity,
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          // Microsoft and the OIDC providers need the email scope spelled out;
          // the plain OAuth2 providers reject an unknown scope.
          ...(provider.id === "microsoft" ? { scopes: "openid email profile" } : {}),
          ...(provider.id === "linkedin" || provider.id === "slack"
            ? { scopes: "openid email profile" }
            : {}),
        },
      });
      if (error) {
        onError(describe(error.message));
        setBusy(false);
      }
    } catch (e) {
      onError(describe(e?.message));
      setBusy(false);
    }
  };
  return (
    <button className="provider" disabled={busy} onClick={click}>
      <Mark id={provider.id} />
      {busy ? "Waiting…" : label || `Continue with ${provider.name}`}
    </button>
  );
}

export function LoginPage({ next }) {
  const ctx = useApp();
  const router = useRouter();
  const [step, setStep] = useState("start");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [guestName, setGuestName] = useState("");
  const [guestIdInput, setGuestIdInput] = useState("");
  const [guestBusy, setGuestBusy] = useState(false);
  const [providers, setProviders] = useState([]);
  const [codeFlow, setCodeFlow] = useState(false);
  const guestAccounts = ctx.ready && !ctx.user ? ctx.guestAccounts() : [];
  // Name the providers the login page recommends most: Google and GitHub when
  // they are switched on, otherwise whatever OAuth providers are enabled.
  const recommended = providers.map((p) => p.name).filter((n) => ["Google", "GitHub"].includes(n));
  const hintNames = recommended.length ? recommended : providers.slice(0, 2).map((p) => p.name);

  useEffect(() => {
    let alive = true;
    fetchAuthProviders().then((st) => {
      if (!alive) return;
      setProviders(enabledProviders(st));
      setCodeFlow(codeFlowEnabled(st));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    rememberNext(next);
  }, [next]);
  useEffect(() => {
    if (!ctx.ready || !ctx.user) return;
    router.navigate({
      to: ctx.user.onboarded
        ? homeDestination(
            ctx.user.prefs,
            ctx.projects.map((pr) => pr.id),
            next,
          )
        : "/onboarding",
      replace: true,
    });
  }, [ctx.ready, ctx.user]);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // Ask the server whether this address may create an account before Supabase
  // Auth is asked to send anything. The server counts signups per client
  // address in a rolling 24 hour window and refuses over the cap; a returning
  // account is always allowed. A failed check never blocks sign-in.
  const signupAllowed = async (addr) => {
    try {
      const r = await fetch("/api/auth/signup-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: String(addr || "").trim() }),
      });
      if (r.status === 429) {
        // An edge rule (vercel.json firewall) counts the same attempts before the
        // API sees them, so the message is the same one the API sends.
        return {
          ok: false,
          error:
            "Too many new accounts from this address. Try again later, or sign in if you already have an account.",
        };
      }
      if (!r.ok) return { ok: true };
      const out = await r.json();
      if (out && out.allowed === false)
        return { ok: false, error: out.error || "Too many new accounts from this address." };
      return { ok: true };
    } catch {
      return { ok: true };
    }
  };

  const sendCode = async (e) => {
    e?.preventDefault();
    if (busy || wait > 0) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr("Enter a valid email address");
    setBusy(true);
    setErr("");
    const gate = await signupAllowed(email.trim());
    if (!gate.ok) {
      setBusy(false);
      return setErr(gate.error);
    }
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      setBusy(false);
      if (error)
        return setErr(
          error.status === 429
            ? "Too many requests. Wait a minute and try again."
            : describe(error.message),
        );
    } catch (e) {
      setBusy(false);
      return setErr(describe(e.message || "Could not send the code."));
    }
    setStep("code");
    setCode("");
    setWait(60);
  };

  const sendLink = async () => {
    if (busy || wait > 0) return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr("Enter a valid email address");
    setBusy(true);
    setErr("");
    const gate = await signupAllowed(email.trim());
    if (!gate.ok) {
      setBusy(false);
      return setErr(gate.error);
    }
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim(),
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      setBusy(false);
      if (error)
        return setErr(
          error.status === 429
            ? "Too many requests. Wait a minute and try again."
            : describe(error.message),
        );
    } catch (e) {
      setBusy(false);
      return setErr(describe(e.message || "Could not send the link."));
    }
    setStep("link");
    setWait(60);
  };

  const startGuest = async () => {
    if (guestBusy) return;
    setGuestBusy(true);
    setErr("");
    try {
      await ctx.guestSignUp(guestName.trim() || undefined);
    } catch (e) {
      setErr(e?.message || "Guest sign-up failed in this browser - storage may be blocked");
    } finally {
      setGuestBusy(false);
    }
  };
  const resumeGuest = async () => {
    if (guestBusy || !guestIdInput.trim()) return;
    setGuestBusy(true);
    setErr("");
    try {
      await ctx.guestResume(guestIdInput.trim(), guestName.trim() || undefined);
    } catch (e) {
      setErr(e?.message || "Could not resume guest workspace in this browser");
    } finally {
      setGuestBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr("");
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim(),
        token: code.trim(),
        type: "email",
      });
      setBusy(false);
      if (error)
        setErr("That code is wrong or has expired. Check the latest email or request a new code.");
    } catch (e) {
      setBusy(false);
      setErr(describe(e.message || "Could not verify the code."));
    }
  };

  if (!ctx.ready || ctx.user) return <Skeleton label="Signing you in…" />;
  return (
    <div style={{ maxWidth: 460, margin: "7vh auto 0" }}>
      <div style={{ textAlign: "center", marginBottom: 18 }}>
        <span
          className="logo"
          style={{ justifyContent: "center" }}
          onClick={() => ctx.nav("landing")}
        >
          <img src="/logo.png" alt="" />
          Mitigo
        </span>
      </div>
      <Card title="Sign in to Mitigo">
        {step === "start" ? (
          <>
            {providers.length > 0 && (
              <>
                <div className="auth-reco">
                  <span className="dot" aria-hidden="true" />
                  <span>
                    <b>Recommended:</b> sign in with {hintNames.join(" or ")} - faster, and your
                    work follows you to any device.
                  </span>
                </div>
                <div style={{ display: "grid", gap: 8, marginBottom: 16 }}>
                  {providers.map((p) => (
                    <ProviderButton key={p.id} provider={p} onError={setErr} />
                  ))}
                </div>
              </>
            )}
            <form
              onSubmit={
                codeFlow
                  ? sendCode
                  : (e) => {
                      e.preventDefault();
                      sendLink();
                    }
              }
            >
              <F
                label="Email"
                type="email"
                value={email}
                onChange={setEmail}
                placeholder="you@company.com"
              />
              {codeFlow ? (
                <>
                  <button className="pri" type="submit" disabled={busy} style={{ width: "100%" }}>
                    {busy ? "Sending…" : "Email me a code"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={sendLink}
                    style={{ width: "100%", marginTop: 8 }}
                  >
                    Email me a sign-in link instead
                  </button>
                </>
              ) : (
                <button className="pri" type="submit" disabled={busy} style={{ width: "100%" }}>
                  {busy ? "Sending…" : "Email me a sign-in link"}
                </button>
              )}
            </form>
            <div style={{ borderTop: "1px solid var(--line)", marginTop: 18, paddingTop: 16 }}>
              <div className="guest-box">
                <h3>Just looking around?</h3>
                <p>A guest workspace lives only in this browser - nothing is uploaded.</p>
                <div className="guest-meta">
                  <span>Works offline in this browser</span>
                  <span>No email or password</span>
                  <span>Attachments can be links</span>
                </div>
                {!!guestAccounts.length && (
                  <div style={{ marginBottom: 12 }}>
                    {guestAccounts.map((g) => (
                      <div key={g.id} className="guest-acct">
                        <span style={{ fontSize: 13 }}>
                          {g.name || "Guest"} <code>{g.id}</code>
                        </span>
                        <Btn
                          onClick={async () => {
                            setGuestBusy(true);
                            try {
                              await ctx.guestSwitch(g.id);
                            } catch (e) {
                              setErr(e?.message || "Could not switch guest account");
                            } finally {
                              setGuestBusy(false);
                            }
                          }}
                        >
                          Use this
                        </Btn>
                      </div>
                    ))}
                  </div>
                )}
                <F
                  label="Guest display name (optional)"
                  value={guestName}
                  onChange={setGuestName}
                  placeholder="Guest"
                />
                <button
                  type="button"
                  disabled={guestBusy || guestAccounts.length >= GUEST_LIMITS.maxGuestAccounts}
                  style={{ width: "100%", marginBottom: 14 }}
                  onClick={startGuest}
                >
                  {guestBusy
                    ? "Creating guest workspace…"
                    : guestAccounts.length >= GUEST_LIMITS.maxGuestAccounts
                      ? "Guest workspace allowance reached - sign in instead"
                      : guestAccounts.length
                        ? "Add another guest account"
                        : "Continue as guest"}
                </button>
                <F
                  label="Resume with a guest ID"
                  value={guestIdInput}
                  onChange={setGuestIdInput}
                  placeholder="GUEST-AB12CD"
                />
                <button
                  type="button"
                  disabled={guestBusy || !guestIdInput.trim()}
                  style={{ width: "100%" }}
                  onClick={resumeGuest}
                >
                  Resume guest workspace
                </button>
                <p style={{ marginTop: 8, fontSize: 12 }}>
                  Keep your guest ID safe - it is the only key to this workspace. Sign in for
                  unlimited projects and storage.
                </p>
              </div>
            </div>
          </>
        ) : step === "link" ? (
          <div>
            <p className="m" style={{ marginBottom: 12 }}>
              We emailed a sign-in link to <b style={{ color: "var(--txt)" }}>{email}</b>. Click it
              on this device to finish signing in - it expires in an hour.
            </p>
            <div className="row">
              <button type="button" disabled={wait > 0 || busy} onClick={sendLink}>
                {wait > 0 ? `Resend in ${wait}s` : "Resend link"}
              </button>
              {codeFlow && (
                <button type="button" disabled={busy} onClick={sendCode}>
                  Use a code instead
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStep("start");
                  setErr("");
                }}
              >
                Change email
              </button>
            </div>
          </div>
        ) : codeFlow ? (
          <form onSubmit={verify}>
            <p className="m" style={{ marginBottom: 12 }}>
              We emailed a code to <b style={{ color: "var(--txt)" }}>{email}</b>.
            </p>
            <label>
              Code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={8}
                value={code}
                autoFocus
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, ""));
                  setErr("");
                }}
              />
            </label>
            <div className="row">
              <button className="pri" type="submit" disabled={busy || code.length < 6}>
                {busy ? "Checking…" : "Verify code"}
              </button>
              <button type="button" disabled={wait > 0 || busy} onClick={sendCode}>
                {wait > 0 ? `Resend in ${wait}s` : "Resend code"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStep("start");
                  setErr("");
                }}
              >
                Change email
              </button>
            </div>
          </form>
        ) : null}
        {ctx.bootError && (
          <p role="alert" style={{ color: "var(--red)", fontSize: 13, marginTop: 12 }}>
            Account loading hit a problem ({ctx.bootError}). Continue as guest below still works.
          </p>
        )}
        {err && (
          <p role="alert" style={{ color: "var(--red)", fontSize: 13, marginTop: 12 }}>
            {err}
          </p>
        )}
      </Card>
    </div>
  );
}

export function CallbackPage() {
  const ctx = useApp();
  const router = useRouter();
  const href = useRouterState({ select: (s) => s.location.href });
  const [urlError] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const h = new URLSearchParams(window.location.hash.slice(1));
    return (
      q.get("error_description") ||
      h.get("error_description") ||
      q.get("error") ||
      h.get("error") ||
      ""
    );
  });
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("code");
    if (code) supabase.auth.exchangeCodeForSession(code).catch(() => {});
  }, []);
  useEffect(() => {
    if (urlError || !ctx.ready) return;
    if (ctx.user) {
      router.navigate({
        to: ctx.user.onboarded ? storedNext() || "/dashboard" : "/onboarding",
        replace: true,
      });
      return;
    }
    const t = setTimeout(() => setStuck(true), 5000);
    return () => clearTimeout(t);
  }, [ctx.ready, ctx.user, urlError, href]);

  const back = () => router.navigate({ to: "/login", replace: true });
  if (urlError)
    return (
      <Retry
        title="Sign-in didn't finish"
        note={describe(urlError)}
        onRetry={back}
        cta="Back to sign in"
      />
    );
  if (ctx.bootError) return <Retry note={ctx.bootError} onRetry={ctx.retry} />;
  if (stuck && !ctx.user)
    return (
      <Retry
        title="Sign-in didn't finish"
        note="No session was created. If your browser blocks cookies or site storage, allow them for this site and try again."
        onRetry={back}
        cta="Back to sign in"
      />
    );
  return <Skeleton label="Signing you in…" />;
}
