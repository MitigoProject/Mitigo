import React, { useEffect, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import { useApp } from "../store.jsx";
import { Card, Btn, Head } from "../comps.jsx";
import { Skeleton } from "../auth-ui.jsx";
import { api } from "../api.js";

const POLICY_TEXT = {
  invite: "Invite only - ask a project manager for an invite link.",
  link: "Anyone with the join link can join as a member.",
  request: "Ask to join and a project manager will approve or reject the request.",
};

function JoinButton({ project, onDone }) {
  const ctx = useApp();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState(null);
  const join = async () => {
    setBusy(true);
    const out = await ctx.requestJoin(project.id);
    setBusy(false);
    if (out) {
      setState(out.status);
      onDone?.();
    }
  };
  if (state === "member" || state === "requested")
    return (
      <span className="m" style={{ fontSize: 12.5 }}>
        {state === "member" ? "You are a member now." : "Request sent - waiting for a manager."}
      </span>
    );
  if (project.joinPolicy === "invite")
    return (
      <span className="m" style={{ fontSize: 12.5 }}>
        Invite only
      </span>
    );
  return (
    <Btn kind="pri" disabled={busy} onClick={join}>
      {busy ? "Working…" : project.joinPolicy === "link" ? "Join now" : "Request to join"}
    </Btn>
  );
}

export function PublicProjects() {
  const ctx = useApp();
  const router = useRouter();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState("");
  const load = () => {
    api
      .get("/api/public/projects")
      .then((out) => setRows(out.projects || []))
      .catch((e) => setErr(e.message || "Could not load the public project list"));
  };
  useEffect(() => {
    load();
  }, [ctx.guestId, ctx.user?.id]);

  return (
    <div style={{ maxWidth: 880, margin: "6vh auto 0" }}>
      <Head title="Projects you can join" muted="visible to your account" />
      <Card>
        {err && (
          <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>
            {err}
          </p>
        )}
        {!rows && !err && <Skeleton label="Loading projects…" />}
        {rows && !rows.length && (
          <p className="m" style={{ fontSize: 13 }}>
            No projects are open to you right now. A project shows here once it is visible to the
            people outside it.
          </p>
        )}
        {!!rows?.length && (
          <div style={{ display: "grid", gap: 10 }}>
            {rows.map((p) => (
              <div
                key={p.id}
                style={{ border: "1px solid var(--line)", borderRadius: 12, padding: 12 }}
              >
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <div>
                    <p style={{ fontSize: 14.5, fontWeight: 600 }}>{p.name}</p>
                    {p.description && (
                      <p className="m" style={{ fontSize: 12.5 }}>
                        {p.description}
                      </p>
                    )}
                    <p className="m" style={{ fontSize: 12, marginTop: 4 }}>
                      {p.counts.total} finding{p.counts.total === 1 ? "" : "s"} -{" "}
                      {POLICY_TEXT[p.joinPolicy] || POLICY_TEXT.invite}
                    </p>
                  </div>
                  <div className="row">
                    {!ctx.user && (
                      <Btn
                        kind="pri"
                        onClick={() =>
                          router.navigate({ to: "/login", search: { next: "/projects" } })
                        }
                      >
                        Sign in to join
                      </Btn>
                    )}
                    {ctx.user && p.joinPolicy !== "invite" && (
                      <JoinButton project={p} onDone={load} />
                    )}
                    {ctx.user && p.joinPolicy === "invite" && (
                      <span className="m" style={{ fontSize: 12.5 }}>
                        Invite only
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <p className="m" style={{ fontSize: 12, marginTop: 12 }}>
          A project manager chooses how people join: invite only, a join link, or request to join.
          Only non-confidential projects that are visible beyond their members are listed here, with
          no evidence or credentials.
        </p>
      </Card>
    </div>
  );
}

/** Signed-in page for a project id: join by policy, or request to join. */
export function JoinProject({ param }) {
  const ctx = useApp();
  const router = useRouter();
  const [info, setInfo] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    if (!ctx.ready) return;
    if (!ctx.user) {
      router.navigate({ to: "/login", search: { next: `/join/${param}` } });
      return;
    }
    api
      .get(`/api/projects/${encodeURIComponent(param || "")}/join`)
      .then(setInfo)
      .catch((e) => setErr(e.message || "Could not check this project"));
  }, [ctx.ready, ctx.user, param]);

  if (!ctx.ready) return <Skeleton />;
  return (
    <div style={{ maxWidth: 520, margin: "8vh auto 0" }}>
      <Head title="Join a project" />
      <Card title={info?.project?.name || "Join a project"}>
        {err && (
          <p role="alert" style={{ color: "var(--red)", fontSize: 13 }}>
            {err}
          </p>
        )}
        {!info && !err && <p className="m">Checking this project…</p>}
        {info && (
          <>
            {info.description && (
              <p className="m" style={{ fontSize: 13, marginBottom: 8 }}>
                {info.description}
              </p>
            )}
            {info.status === "active" ? (
              <>
                <p style={{ fontSize: 13.5, marginBottom: 10 }}>
                  You are already a member of this project.
                </p>
                <Btn kind="pri" onClick={() => ctx.nav("overview/" + info.project.id)}>
                  Open the project
                </Btn>
              </>
            ) : info.status === "requested" ? (
              <p style={{ fontSize: 13.5 }}>
                Your request to join is waiting for a project manager.
              </p>
            ) : info.joinPolicy === "invite" ? (
              <p style={{ fontSize: 13.5 }}>
                This project is invite only. Ask a project manager for an invite link.
              </p>
            ) : (
              <>
                <p style={{ fontSize: 13.5, marginBottom: 10 }}>
                  {info.joinPolicy === "link"
                    ? "This project accepts anyone who asks to join. You join straight away as a Developer."
                    : "Send a request to join. A project manager approves or rejects it."}
                </p>
                <JoinButton project={{ ...info.project, joinPolicy: info.joinPolicy }} />
              </>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
