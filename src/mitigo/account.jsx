import React, { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useApp } from "./store.jsx";
import { Card, Btn } from "./comps.jsx";
import {
  PROVIDERS,
  ProviderButton,
  rememberNext,
  fetchAuthProviders,
  enabledProviders,
} from "./auth-ui.jsx";

const useAuthUser = (dep) => {
  const [state, setState] = useState({ loading: true, user: null, error: "" });
  const load = () =>
    supabase.auth
      .getUser()
      .then(({ data, error }) =>
        setState({ loading: false, user: data.user, error: error?.message || "" }),
      );
  useEffect(() => {
    load();
  }, [dep]);
  return { ...state, reload: load };
};
const deviceName = () => {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "this device";
  return `${browser} on ${os}`;
};

export function SecurityCard() {
  const ctx = useApp();
  const { user, loading } = useAuthUser();
  return (
    <Card title="Security">
      <p className="folder">
        {deviceName()} <span className="p">This device</span>
      </p>
      <p className="m" style={{ fontSize: 12.5 }}>
        {loading
          ? "Loading…"
          : user?.last_sign_in_at
            ? `Last sign-in ${new Date(user.last_sign_in_at).toLocaleString("en-GB")}`
            : ""}
      </p>
      <div className="row" style={{ marginTop: 10 }}>
        <Btn onClick={() => ctx.signOut()}>Sign out this device</Btn>
        <Btn kind="danger" onClick={() => ctx.signOutEverywhere()}>
          Sign out everywhere
        </Btn>
      </div>
    </Card>
  );
}

export function AccountsCard() {
  const { user, loading, error, reload } = useAuthUser();
  const [err, setErr] = useState("");
  const [providers, setProviders] = useState([]);
  useEffect(() => {
    rememberNext("/settings");
  }, []);
  useEffect(() => {
    let alive = true;
    fetchAuthProviders().then((st) => {
      if (alive) setProviders(enabledProviders(st));
    });
    return () => {
      alive = false;
    };
  }, []);
  const have = new Set((user?.identities || []).map((i) => i.provider));
  return (
    <Card title="Connected accounts">
      {loading ? (
        <div className="skel" style={{ height: 80 }} />
      ) : error ? (
        <>
          <p role="alert" className="m">
            {error}
          </p>
          <Btn onClick={reload}>Try again</Btn>
        </>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {(providers.length ? providers : PROVIDERS.filter((p) => have.has(p.identity))).map(
            (p) =>
              have.has(p.identity) ? (
                <p className="folder" key={p.id}>
                  {p.name} <span className="p">Connected</span>
                </p>
              ) : (
                <div key={p.id} onClick={() => setTimeout(reload, 4000)}>
                  <ProviderButton provider={p} onError={setErr} label={`Connect ${p.name}`} />
                </div>
              ),
          )}
          <p className="folder">
            Email sign-in <span className="p">{user?.email}</span>
          </p>
          <p className="m" style={{ fontSize: 12.5 }}>
            Connect with the same email address. A different email signs you into a separate
            account.
          </p>
          {err && (
            <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>
              {err}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
