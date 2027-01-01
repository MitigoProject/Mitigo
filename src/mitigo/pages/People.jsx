import { SecurityCard, AccountsCard } from "../account.jsx";
import React, { useState } from "react";
import { useApp, PERMS, PERM_LABELS, BUILTIN_ROLES, ROLE_DESCS } from "../store.jsx";
import { Icon } from "../icons.jsx";
import {
  AdvancedUserCard,
  BackupConnectionsCard,
  DeveloperCard,
  ExportEverythingCard,
} from "../advanced.jsx";
import {
  Card,
  Grid,
  Btn,
  Head,
  F,
  TA,
  Sel,
  Table,
  SevPill,
  StPill,
  List,
  ChkOne,
  download,
  Empty,
  Modal,
  Avatar,
  refCell,
  NoProject,
} from "../comps.jsx";
import {
  ACCESS_VISIBILITIES,
  CONFIDENTIALITIES,
  CONFIDENTIALITY_LABELS,
  JOIN_POLICIES,
  JOIN_POLICY_LABELS,
  VISIBILITY_LABELS,
  accessSummary,
  joinSummary,
  normalizeAccess,
} from "../access.js";
import { fileToB64 } from "../api.js";
import { Denied, NotFound, REPORT_TEMPLATES } from "./Work.jsx";
import { DownloadBar } from "../download.jsx";
import { ConnectorsCard } from "../connectors.jsx";
import { AiSettingsCard } from "../ai-cards.jsx";
import { AppearanceCard } from "../AppearanceCard.jsx";
import { StorageCard } from "../StorageCard.jsx";
import { PROJECT_FILE_DEFAULTS } from "../storage-caps.js";

const MEMBERS_SECTIONS = [
  {
    id: "team",
    icon: "users",
    label: "Team",
    note: "Everyone in this project, their role and their status.",
  },
  {
    id: "invite",
    icon: "plus",
    label: "Invite",
    note: "Send one invite, or paste a list of emails to invite together.",
  },
  {
    id: "join",
    icon: "link",
    label: "How people join",
    note: "Whether people join by invite, by link or by request.",
  },
  {
    id: "roles",
    icon: "shield",
    label: "Roles",
    note: "What each built-in role can do, and your own custom roles.",
  },
];

export function Members({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  const [mTab, setMTab] = useState("team");
  const [email, setEmail] = useState("");
  const [bulk, setBulk] = useState("");
  const [role, setRole] = useState("Developer");
  const [rn, setRn] = useState("");
  const [rp, setRp] = useState(["view"]);
  const [tpl, setTpl] = useState("Developer");
  const [lastInvite, setLastInvite] = useState(null);
  const [joinLink, setJoinLink] = useState(null);
  if (!proj) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("manage_members", pid)) return <Denied />;
  const members = ctx.members.filter((m) => m.status !== "requested" && m.projectId === pid);
  const customRoles = ctx.roles[pid] || [];
  const pending = ctx.invites.filter(
    (i) => i.projectId === pid && i.status === "pending" && i.email,
  );
  const joinLinks = ctx.invites.filter(
    (i) => i.projectId === pid && i.status === "pending" && !i.email,
  );
  const requests = (ctx.joinRequests || []).filter((r) => r.projectId === pid);
  const access = normalizeAccess(ctx.rulesFor(pid)?.access);
  const joinPolicy = access.joinPolicy;
  return (
    <>
      <Head
        title="Members and roles"
        section={{
          sections: MEMBERS_SECTIONS,
          value: mTab,
          onChange: setMTab,
          label: "Members sections",
        }}
        actions={
          <Btn
            onClick={() => ctx.nav("overview/" + pid)}
            title={"Open the project overview: " + proj.name}
          >
            Project overview
          </Btn>
        }
      />
      {/* The section strip comes back beside the dropdown: the dropdown hides
          Invite and Roles behind a closed menu whose mobile label reads only
          "Team", so on a phone the way to add a person was invisible. The
          strip keeps every section one tap away at every width. */}
      <nav className="page-tabs" aria-label="Members sections">
        {MEMBERS_SECTIONS.map((sec) => (
          <button
            key={sec.id}
            type="button"
            className={"page-tab" + (sec.id === mTab ? " on" : "")}
            aria-current={sec.id === mTab ? "page" : undefined}
            onClick={() => setMTab(sec.id)}
          >
            <Icon name={sec.icon} size={15} />
            {sec.label}
          </button>
        ))}
      </nav>
      <p className="m set-note">
        {(MEMBERS_SECTIONS.find((s) => s.id === mTab) || MEMBERS_SECTIONS[0]).note}
      </p>
      {mTab === "team" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Team">
              <div className="row" style={{ marginBottom: 10 }}>
                <Btn kind="pri" onClick={() => setMTab("invite")}>
                  <Icon name="plus" size={15} />
                  Invite member
                </Btn>
                <Btn onClick={() => ctx.nav("rules/" + pid)}>Project settings</Btn>
              </div>
              <ul className="rowlist member-list">
                {members.map((m) => {
                  const who = ctx.userByName(m.userId);
                  const roleVal =
                    m.role === "custom" ? "custom|" + (m.customRole || "custom") : m.role;
                  const suspended = m.status === "suspended";
                  return (
                    <li className="rowitem member-row" key={m.id}>
                      <Avatar u={who} />
                      <div className="member-main">
                        <p className="member-name">
                          {who.name}
                          {m.userId === ctx.user.id ? <span className="m"> (you)</span> : null}
                          {suspended ? <span className="p High">Suspended</span> : null}
                        </p>
                        <p className="m member-email">{who.email || "No email on file"}</p>
                      </div>
                      <div className="member-acts">
                        <label className="sr-only" htmlFor={"role-" + m.id}>
                          Role for {who.name}
                        </label>
                        <select
                          id={"role-" + m.id}
                          value={roleVal}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v.startsWith("custom|"))
                              ctx.changeRole(pid, m.id, "custom", v.split("|")[1]);
                            else ctx.changeRole(pid, m.id, v);
                          }}
                        >
                          {BUILTIN_ROLES.map((r) => (
                            <option key={r.name}>{r.name}</option>
                          ))}
                          {customRoles.map((cr) => (
                            <option key={cr.id} value={"custom|" + cr.name}>
                              {cr.name} (custom)
                            </option>
                          ))}
                        </select>
                        {suspended ? (
                          <Btn onClick={() => ctx.setMemberStatus(m.id, "active")}>Reactivate</Btn>
                        ) : (
                          <Btn
                            disabled={m.userId === ctx.user.id}
                            title={
                              m.userId === ctx.user.id
                                ? "You cannot suspend yourself"
                                : "Pause their access without removing them"
                            }
                            onClick={() => {
                              if (
                                confirm(
                                  "Suspend " +
                                    who.name +
                                    "? They lose access until reactivated; their work stays.",
                                )
                              )
                                ctx.setMemberStatus(m.id, "suspended");
                            }}
                          >
                            Suspend
                          </Btn>
                        )}
                        <Btn
                          className="danger"
                          onClick={() => {
                            if (confirm("Remove " + who.name + " from " + proj.name + "?"))
                              ctx.removeMember(pid, m.id);
                          }}
                        >
                          Remove
                        </Btn>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!members.length && (
                <p className="m" style={{ fontSize: 13 }}>
                  No members yet. Use Invite member to add the first person.
                </p>
              )}
              <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                Suspended members keep their history but cannot sign in to this project. The last
                Owner cannot be suspended, demoted or removed - transfer ownership first (Project
                settings).
              </p>
            </Card>
          </div>
        </section>
      )}
      {mTab === "invite" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="Invite member">
              <F label="Email" value={email} onChange={setEmail} placeholder="dev@company.com" />
              <Sel
                label="Role at invite time"
                value={role}
                onChange={setRole}
                options={[...BUILTIN_ROLES.map((r) => r.name), ...customRoles.map((c) => c.name)]}
              />
              <div className="row">
                <Btn
                  kind="pri"
                  onClick={async () => {
                    const want = email;
                    const out = await ctx.inviteMember(pid, want, role);
                    if (out?.token)
                      setLastInvite({
                        email: want,
                        role,
                        token: out.token,
                        emailed: !!out.emailed,
                        link: `${location.origin}/invite/${out.token}`,
                      });
                    setEmail("");
                  }}
                >
                  Create invite
                </Btn>
                <Btn
                  onClick={() => {
                    const l = ctx.copyInviteLink(pid, email);
                    if (l)
                      setLastInvite({
                        email: email || "invitee",
                        role,
                        token: l.split("/").pop(),
                        emailed: false,
                        link: l,
                      });
                  }}
                >
                  Copy link for last invite
                </Btn>
              </div>
              {lastInvite && (
                <div
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 12,
                    padding: 12,
                    margin: "10px 0",
                  }}
                >
                  <p style={{ fontSize: 13, marginBottom: 6 }}>
                    Invite for <b>{lastInvite.email}</b> as <b>{lastInvite.role}</b>
                    {lastInvite.emailed ? " was emailed." : " is ready - send them this link:"}
                  </p>
                  <code style={{ fontSize: 12, wordBreak: "break-all" }}>{lastInvite.link}</code>
                  <div className="row" style={{ marginTop: 8 }}>
                    <Btn
                      onClick={() =>
                        navigator.clipboard?.writeText(lastInvite.link).then(
                          () => ctx.say("Invite link copied"),
                          () => ctx.say("Copy failed", true),
                        )
                      }
                    >
                      Copy invite link
                    </Btn>
                    <a className="btnlink" href={lastInvite.link} target="_blank" rel="noreferrer">
                      Open invite page
                    </a>
                    <Btn onClick={() => setLastInvite(null)}>Dismiss</Btn>
                  </div>
                  {!lastInvite.emailed && (
                    <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                      No mailer is configured on this deployment, so the invite is a link you share
                      yourself. Once SMTP is set up the same button emails it automatically.
                    </p>
                  )}
                </div>
              )}
              <TA
                label="Or invite several people at once - one email per line, same role as above"
                value={bulk}
                onChange={setBulk}
                placeholder={"ana@company.com\nben@company.com"}
              />
              <Btn
                onClick={async () => {
                  const list = [
                    ...new Set(
                      bulk
                        .split(/[\s,;]+/)
                        .map((e) => e.trim().toLowerCase())
                        .filter((e) => e.includes("@")),
                    ),
                  ];
                  if (!list.length) return ctx.say("Paste at least one email address", true);
                  for (const e of list) await ctx.inviteMember(pid, e, role);
                  setBulk("");
                }}
              >
                Invite everyone in the box
              </Btn>
              <p className="m" style={{ marginTop: 8, fontSize: 12 }}>
                Invites expire in 7 days. The invitee signs up or signs in with that exact email and
                opens the link. If a mailer is configured the invite is emailed too; otherwise share
                the link directly.
              </p>
              {!!pending.length && (
                <>
                  <hr className="sep" />
                  <Table
                    cols={["Email", "Role", "Expires", "Link", ""]}
                    rows={pending.map((i) => [
                      i.email || "Join link",
                      i.role,
                      new Date(i.expiresAt).toLocaleDateString("en-GB"),
                      <Btn
                        key="b"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${location.origin}/invite/${i.token}`);
                          ctx.say("Link copied");
                        }}
                      >
                        Copy
                      </Btn>,
                      <Btn
                        key="r"
                        className="danger"
                        onClick={() => {
                          if (
                            confirm(
                              "Revoke the invite for " +
                                (i.email || "this join link") +
                                "? The link stops working at once.",
                            )
                          )
                            ctx.revokeInvite(i.id);
                        }}
                      >
                        Revoke
                      </Btn>,
                    ])}
                  />
                </>
              )}
            </Card>
          </div>
        </section>
      )}
      {mTab === "join" && (
        <section className="dsec">
          <div className="dgrid">
            {joinPolicy === "request" && (
              <Card title="Join requests" className="wide">
                {requests.length ? (
                  <Table
                    cols={["Who", "Requested role", "Requested", "Actions"]}
                    rows={requests.map((r) => {
                      const who = ctx.userByName(r.userId);
                      return [
                        <span key="w">
                          {who.name || r.userId}
                          <span className="m" style={{ fontSize: 12 }}>
                            {who.email ? " - " + who.email : ""}
                          </span>
                        </span>,
                        r.role,
                        new Date(r.at).toLocaleDateString("en-GB"),
                        <span key="a" className="row">
                          <Btn kind="pri" onClick={() => ctx.approveJoinRequest(r.id)}>
                            Approve
                          </Btn>
                          <Btn
                            className="danger"
                            onClick={() => {
                              if (
                                confirm("Reject the request from " + (who.name || r.userId) + "?")
                              )
                                ctx.rejectJoinRequest(r.id);
                            }}
                          >
                            Reject
                          </Btn>
                        </span>,
                      ];
                    })}
                  />
                ) : (
                  <p className="m" style={{ fontSize: 13 }}>
                    No pending join requests. People signed in who open this project can ask to
                    join, and the request lands here.
                  </p>
                )}
                <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                  Join requests give no access until you approve them. Anyone who can manage members
                  can approve or reject.
                </p>
              </Card>
            )}
          </div>
        </section>
      )}
      {mTab === "roles" && (
        <section className="dsec">
          <div className="dgrid">
            <Card title="How people can join">
              <p className="m" style={{ fontSize: 13, marginBottom: 10 }}>
                {joinSummary(access)}
              </p>
              {joinPolicy === "link" ? (
                <>
                  <Sel
                    label="Role given to anyone who joins with the link"
                    value={role}
                    onChange={setRole}
                    options={[
                      ...BUILTIN_ROLES.map((r) => r.name).filter((r) => r !== "Owner"),
                      ...customRoles.map((c) => c.name),
                    ]}
                  />
                  <div className="row">
                    <Btn
                      kind="pri"
                      onClick={async () => {
                        const out = await ctx.createJoinLink(
                          pid,
                          role === "Owner" ? "Developer" : role,
                        );
                        if (out?.token) setJoinLink(`${location.origin}/invite/${out.token}`);
                      }}
                    >
                      Create join link
                    </Btn>
                  </div>
                  {joinLink && (
                    <div
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 12,
                        padding: 12,
                        margin: "10px 0",
                      }}
                    >
                      <p style={{ fontSize: 13, marginBottom: 6 }}>
                        Join link ready - anyone signed in who opens it joins as <b>{role}</b>.
                      </p>
                      <code style={{ fontSize: 12, wordBreak: "break-all" }}>{joinLink}</code>
                      <div className="row" style={{ marginTop: 8 }}>
                        <Btn
                          onClick={() =>
                            navigator.clipboard?.writeText(joinLink).then(
                              () => ctx.say("Join link copied"),
                              () => ctx.say("Copy failed", true),
                            )
                          }
                        >
                          Copy join link
                        </Btn>
                        <Btn onClick={() => setJoinLink(null)}>Dismiss</Btn>
                      </div>
                    </div>
                  )}
                  {!!joinLinks.length && (
                    <>
                      <hr className="sep" />
                      <Table
                        cols={["Role", "Expires", "Link", ""]}
                        rows={joinLinks.map((i) => [
                          i.role,
                          new Date(i.expiresAt).toLocaleDateString("en-GB"),
                          <Btn
                            key="b"
                            onClick={() => {
                              navigator.clipboard?.writeText(
                                `${location.origin}/invite/${i.token}`,
                              );
                              ctx.say("Join link copied");
                            }}
                          >
                            Copy
                          </Btn>,
                          <Btn
                            key="r"
                            className="danger"
                            onClick={() => {
                              if (confirm("Revoke this join link? It stops working at once."))
                                ctx.revokeInvite(i.id);
                            }}
                          >
                            Revoke
                          </Btn>,
                        ])}
                      />
                    </>
                  )}
                  <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                    Join links are not tied to an email. Each one works once; create a fresh link
                    for each person you invite.
                  </p>
                </>
              ) : joinPolicy === "request" ? (
                <p className="m" style={{ fontSize: 12.5 }}>
                  People can ask to join from the project page. Approve or reject the requests
                  above. Email invites still work as usual.
                </p>
              ) : (
                <p className="m" style={{ fontSize: 12.5 }}>
                  Invite only: send an email invite below. Nobody can add themselves to this
                  project.
                </p>
              )}
              <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                Change this in <a href={`/rules/${pid}`}>Project settings</a> under “How people
                join”.
              </p>
            </Card>
            <Card title="Create custom role">
              <Sel
                label="Start from a built-in role"
                value={tpl}
                onChange={(v) => {
                  setTpl(v);
                  setRp(BUILTIN_ROLES.find((r) => r.name === v)?.perms || ["view"]);
                }}
                options={BUILTIN_ROLES.map((r) => r.name)}
              />
              <F label="Role name" value={rn} onChange={setRn} />
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 6,
                  marginBottom: 12,
                }}
              >
                {PERMS.map((p) => (
                  <ChkOne
                    key={p}
                    label={PERM_LABELS[p]}
                    checked={rp.includes(p)}
                    onChange={(on) =>
                      setRp(rp.includes(p) ? rp.filter((x) => x !== p) : [...rp, p])
                    }
                  />
                ))}
              </div>
              <Btn
                kind="pri"
                onClick={() => {
                  ctx.createCustomRole(pid, { name: rn, perms: rp });
                  setRn("");
                  setRp(["view"]);
                }}
              >
                Save role
              </Btn>
              <p className="m" style={{ marginTop: 8, fontSize: 12 }}>
                Custom roles must include “View project” and can only grant the permissions listed
                here - the server enforces the same list on every request.
              </p>
              {customRoles.map((cr) => (
                <CustomRoleEditor key={cr.id} pid={pid} role={cr} />
              ))}
            </Card>
            <Card title="Built-in roles and permissions" className="wide">
              <Table
                cols={["Permission", ...BUILTIN_ROLES.map((r) => r.name)]}
                rows={PERMS.map((p) => [
                  PERM_LABELS[p],
                  ...BUILTIN_ROLES.map((r) => (r.perms.includes(p) ? "✓" : "-")),
                ])}
              />
              <List items={BUILTIN_ROLES.map((r) => `${r.name} - ${ROLE_DESCS[r.name]}`)} />
              <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                New built-ins: Security Lead (triage and approvals), QA / Retester (verifies fixes),
                DevOps (integrations and backups), Auditor (read-only with the full log) and Client
                (follows findings and exports). Owner is the only built-in that can delete reports.
              </p>
            </Card>
          </div>
        </section>
      )}
    </>
  );
}

function CustomRoleEditor({ pid, role }) {
  const ctx = useApp();
  const [name, setName] = useState(role.name);
  const [perms, setPerms] = useState(role.perms);
  const using = ctx.members.filter(
    (m) => m.projectId === pid && m.role === "custom" && m.customRole === role.name,
  ).length;
  return (
    <div style={{ borderTop: "1px solid var(--line)", marginTop: 12, paddingTop: 10 }}>
      <F label="Custom role" value={name} onChange={setName} />
      <p className="m" style={{ fontSize: 12 }}>
        Used by {using} member(s). Renaming updates those members automatically.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 10 }}>
        {PERMS.map((p) => (
          <ChkOne
            key={p}
            label={PERM_LABELS[p]}
            checked={perms.includes(p)}
            onChange={(on) =>
              setPerms(perms.includes(p) ? perms.filter((x) => x !== p) : [...perms, p])
            }
          />
        ))}
      </div>
      <div className="row">
        <Btn kind="pri" onClick={() => ctx.updateCustomRole(pid, role.id, { name, perms })}>
          Save role
        </Btn>
        <Btn
          className="danger"
          onClick={() => {
            if (
              confirm(`Delete custom role ${role.name}? Members using it must be reassigned first.`)
            )
              ctx.deleteCustomRole(pid, role.id);
          }}
        >
          Delete
        </Btn>
      </div>
    </div>
  );
}

function AccessCard({ pid, access }) {
  const ctx = useApp();
  const [acc, setAcc] = useState(() => normalizeAccess(access));
  const canChange = ctx.can("manage_settings", pid);
  const set = (k) => (v) => setAcc((o) => normalizeAccess({ ...o, [k]: v }));
  const noEdit = () => {};
  const eff = normalizeAccess(acc);
  return (
    <Card title="Access & confidentiality">
      <Sel
        label="Who can see this project"
        value={acc.visibility}
        onChange={canChange ? set("visibility") : noEdit}
        options={ACCESS_VISIBILITIES.map((v) => v + "|" + VISIBILITY_LABELS[v])}
      />
      <Sel
        label="Confidentiality"
        value={acc.confidentiality}
        onChange={canChange ? set("confidentiality") : noEdit}
        options={CONFIDENTIALITIES.map((v) => v + "|" + CONFIDENTIALITY_LABELS[v])}
      />
      {eff.visibility === "public" ? (
        <ChkOne
          label="Allow guests (no account) to view this public project"
          checked={eff.guestAccess}
          onChange={canChange ? set("guestAccess") : noEdit}
        />
      ) : (
        <p className="m" style={{ fontSize: 12.5 }}>
          Guest access applies when visibility is Anyone (public): guests would then see this
          project read-only with no account.
        </p>
      )}
      <Sel
        label="How people join"
        value={acc.joinPolicy}
        onChange={canChange ? set("joinPolicy") : noEdit}
        options={JOIN_POLICIES.map((v) => v + "|" + JOIN_POLICY_LABELS[v])}
      />
      <p className="m" style={{ fontSize: 12.5, margin: "8px 0" }}>
        {joinSummary(acc)}
      </p>
      <p className="m" style={{ fontSize: 12.5, margin: "8px 0" }}>
        {accessSummary(acc)}
      </p>
      {acc.confidentiality === "confidential" && (
        <p className="m" style={{ fontSize: 12.5 }}>
          Confidential projects stay Members only - the visibility choice is locked, and nothing is
          ever listed publicly.
        </p>
      )}
      {acc.confidentiality === "internal" && acc.visibility === "public" && (
        <p className="m" style={{ fontSize: 12.5 }}>
          Internal projects can be visible to signed-in users, but not public - this saves as
          signed-in only.
        </p>
      )}
      {canChange ? (
        <Btn kind="pri" onClick={() => ctx.saveRules(pid, { access: normalizeAccess(acc) })}>
          Save access settings
        </Btn>
      ) : (
        <p className="m" style={{ fontSize: 12.5 }}>
          Only members with the Change project settings permission can change who can see this
          project.
        </p>
      )}
      <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
        Non-members never see evidence or credentials: public views hide impact, steps, PoC,
        remediation, comments, files and asset credential notes, and show team members by name and
        role only. Members keep full access either way.
      </p>
    </Card>
  );
}

// The Project settings page used to be one long scroll of fourteen cards.
// Grouping them behind a section strip keeps the same fields, reachable one
// click from the top instead of a long scroll.
const RULES_SECTIONS = [
  {
    id: "basics",
    icon: "folder",
    label: "Basics & access",
    note: "Name, description, reference prefix, organisation, who can see the project, and ownership.",
  },
  {
    id: "workflow",
    icon: "workflow",
    label: "Workflow & SLA",
    note: "SLA days per severity, who can report, who approves closure, uploads and the API switches.",
  },
  {
    id: "branding",
    icon: "palette",
    label: "Branding & digests",
    note: "Logo and colours, organisation-level settings, digest schedules and compliance preferences.",
  },
  {
    id: "advanced",
    icon: "settings",
    label: "Advanced rules",
    note: "Deep workflow switches, custom fields, report templates and the project administration block.",
  },
  {
    id: "sharing",
    icon: "link",
    label: "Share links",
    note: "Expiring read-only links for clients, plus their audit history.",
  },
];

export function Rules({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const [rules, setRules] = useState(() => structuredClone(ctx.rulesFor(pid)));
  const [basic, setBasic] = useState(() => ({
    name: ctx.projectOf(pid)?.name || "",
    description: ctx.projectOf(pid)?.description || "",
    prefix: ctx.projectOf(pid)?.prefix || "",
    orgId: ctx.projectOf(pid)?.orgId || "",
  }));
  const [transferTo, setTransferTo] = useState("");
  if (!ctx.projectOf(pid)) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("edit_rules", pid)) return <Denied />;
  const set = (k) => (v) => setRules((o) => ({ ...o, [k]: v }));
  const setSla = (s) => (v) => setRules((o) => ({ ...o, sla: { ...o.sla, [s]: Number(v) || 0 } }));
  const setB = (k) => (v) => setBasic((o) => ({ ...o, [k]: v }));
  const setAdmin = (k) => (v) => setRules((o) => ({ ...o, admin: { ...(o.admin || {}), [k]: v } }));
  const isOwner = ctx.isProjectOwner(pid);
  const [section, setSection] = useState("basics");
  const pick = (id) => setSection(id);
  return (
    <>
      <Head
        title="Project settings"
        muted={ctx.projectOf(pid).name}
        section={{
          sections: RULES_SECTIONS,
          value: section,
          onChange: pick,
          label: "Project settings sections",
        }}
        actions={<Btn onClick={() => ctx.nav("overview/" + pid)}>{ctx.projectOf(pid).name}</Btn>}
      />
      <p className="m set-note">
        {(RULES_SECTIONS.find((sec) => sec.id === section) || RULES_SECTIONS[0]).note}
      </p>
      {section === "basics" && (
        <Grid>
          <Card title="Project basics">
            <F label="Project name" value={basic.name} onChange={setB("name")} />
            <TA label="Description" value={basic.description} onChange={setB("description")} />
            <F
              label="Finding reference prefix (MTG → MTG-0001)"
              value={basic.prefix}
              onChange={(v) => setB("prefix")(v.toUpperCase())}
            />
            <Sel
              label="Organisation"
              value={basic.orgId || ""}
              onChange={setB("orgId")}
              options={[
                "|No organisation",
                ...(ctx.organizations || []).map(
                  (o) => o.id + "|" + o.name + (o.archived ? " (archived)" : ""),
                ),
              ]}
            />
            <Btn kind="pri" onClick={() => ctx.updateProject(pid, basic)}>
              Save basics
            </Btn>
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              The prefix applies to findings created from now on; existing references keep theirs.
            </p>
          </Card>
          <AccessCard pid={pid} access={rules.access} />
          {isOwner && (
            <Card title="Ownership">
              <Sel
                label="Transfer ownership to"
                value={transferTo}
                onChange={setTransferTo}
                options={[
                  "",
                  ...ctx
                    .projectMembers(pid)
                    .filter((m) => m.userId !== ctx.user.id)
                    .map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
                ]}
              />
              <Btn
                className="danger"
                disabled={!transferTo}
                onClick={() => {
                  if (
                    confirm(
                      "Transfer ownership? You become Project Manager and the other member becomes Owner with full control.",
                    )
                  )
                    ctx.transferOwnership(pid, transferTo);
                }}
              >
                Transfer ownership
              </Btn>
              <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
                Only the project Owner sees this - the member who created the project, or whoever
                the Owner role was transferred to. The Owner is the only built-in role that can
                delete reports.
              </p>
            </Card>
          )}
          {isOwner && (
            <Card title="Delete this project">
              <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
                Moves the project to the trash. Findings, assets and members stay attached and you
                can restore it from Projects → Trash at any time.
              </p>
              <Btn
                className="danger"
                onClick={() => {
                  if (
                    confirm(
                      `Move project "${ctx.projectOf(pid).name}" to the trash? You can restore it from the Projects page.`,
                    )
                  )
                    ctx.deleteProject(pid).then(() => ctx.nav("projects"));
                }}
              >
                <Icon name="trash" size={15} />
                Delete project
              </Btn>
            </Card>
          )}
        </Grid>
      )}
      {section === "workflow" && (
        <Grid>
          <Card title="SLA days">
            {["Critical", "High", "Medium", "Low"].map((s) => (
              <F key={s} label={s} type="number" value={rules.sla[s]} onChange={setSla(s)} />
            ))}
            <Sel
              label="Severity scheme"
              value={rules.scheme}
              onChange={set("scheme")}
              options={["CVSS 4.0", "CVSS 3.1"]}
            />
            <ChkOne
              label="Warn before the SLA breach (assignee and managers)"
              checked={!!rules.slaWarn}
              onChange={(v) => setRules((o) => ({ ...o, slaWarn: v }))}
            />
            <F
              label="Warn when this many days are left"
              type="number"
              value={rules.slaWarnDays ?? 2}
              onChange={(v) => setRules((o) => ({ ...o, slaWarnDays: Number(v) || 0 }))}
            />
            <TA
              label="SLA holidays (YYYY-MM-DD, comma separated - skipped when business-day SLA is on)"
              value={(rules.slaHolidays || []).join(", ")}
              onChange={(v) =>
                setRules((o) => ({
                  ...o,
                  slaHolidays: v.split(/[\s,]+/).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x)),
                }))
              }
              placeholder="2026-12-25, 2026-01-01"
            />
          </Card>
          <Card title="Reporting">
            <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
              {[
                "Title required",
                "Impact required",
                "Steps required",
                "PoC required",
                "Remediation required",
                "CVE required",
                "Endpoint required",
                "References required",
                "CVSS required",
                "Affected versions required",
              ].map((req) => (
                <ChkOne
                  key={req}
                  label={req}
                  checked={rules.required.includes(req)}
                  onChange={(on) =>
                    setRules((o) => ({
                      ...o,
                      required: on ? [...o.required, req] : o.required.filter((x) => x !== req),
                    }))
                  }
                />
              ))}
            </div>
            <Sel
              label="Who can report"
              value={rules.whoCanReport}
              onChange={set("whoCanReport")}
              options={["Pentesters", "Any member"]}
            />
            <Sel
              label="Auto-assign"
              value={rules.autoAssign}
              onChange={set("autoAssign")}
              options={["Asset owner", "Project Manager", "Manual"]}
            />
            <Sel
              label="Revalidation requests"
              value={rules.revalWho}
              onChange={set("revalWho")}
              options={["Any member", "Developers only"]}
            />
            <F
              label="Revalidation cooldown (days)"
              type="number"
              value={rules.revalCooldownDays}
              onChange={(v) => setRules((o) => ({ ...o, revalCooldownDays: Number(v) || 0 }))}
            />
          </Card>
          <Card title="Closure">
            <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
              <ChkOne
                label="Retest is mandatory"
                checked={rules.retestMandatory}
                onChange={(v) => setRules((o) => ({ ...o, retestMandatory: v }))}
              />
              <ChkOne
                label="Commit or PR link required"
                checked={rules.commitRequired}
                onChange={(v) => setRules((o) => ({ ...o, commitRequired: v }))}
              />
              <ChkOne
                label="Retest evidence required"
                checked={rules.evidenceRequired}
                onChange={(v) => setRules((o) => ({ ...o, evidenceRequired: v }))}
              />
              <ChkOne
                label="Escalate overdue items"
                checked={rules.escalateOverdue}
                onChange={(v) => setRules((o) => ({ ...o, escalateOverdue: v }))}
              />
              <ChkOne
                label="Notify on status change"
                checked={rules.notifyStatus}
                onChange={(v) => setRules((o) => ({ ...o, notifyStatus: v }))}
              />
            </div>
            <Sel
              label="Who can approve closure"
              value={rules.approveBy}
              onChange={set("approveBy")}
              options={["Project Manager", "Owner", "Pentester"]}
            />
            <F
              label="Approvals needed to close (quorum)"
              type="number"
              value={rules.approvalQuorum ?? 1}
              onChange={(v) =>
                setRules((o) => ({ ...o, approvalQuorum: Math.max(1, Number(v) || 1) }))
              }
            />
            <F
              label="Critical findings: minimum evidence size in MB before closure (0 = off)"
              type="number"
              value={rules.criticalEvidenceMb ?? 0}
              onChange={(v) => setRules((o) => ({ ...o, criticalEvidenceMb: Number(v) || 0 }))}
            />
            <p className="m" style={{ fontSize: 12 }}>
              With a quorum above 1, approvers click Approve once each; the finding closes when
              enough distinct approvers have approved. Rejection resets the count.
            </p>
          </Card>
          <Card title="Advanced - limits and integrations">
            <F
              label="Max attachment size in MB (0 = default 25, hard cap 25)"
              type="number"
              value={rules.maxFileSizeMb ?? PROJECT_FILE_DEFAULTS.maxFileSizeMb}
              onChange={(v) =>
                setRules((o) => ({
                  ...o,
                  maxFileSizeMb: Math.min(PROJECT_FILE_DEFAULTS.maxFileSizeMb, Number(v) || 0),
                }))
              }
            />
            <F
              label="Storage quota for this project in MB (0 = no quota. Server limits still apply and cannot be raised here)"
              type="number"
              value={rules.storageQuotaMb ?? PROJECT_FILE_DEFAULTS.storageQuotaMb}
              onChange={(v) =>
                setRules((o) => ({ ...o, storageQuotaMb: Math.max(0, Number(v) || 0) }))
              }
            />
            <F
              label="Max attachments per finding (0 = 10)"
              type="number"
              value={rules.maxFilesPerReport ?? PROJECT_FILE_DEFAULTS.maxFilesPerReport}
              onChange={(v) => setRules((o) => ({ ...o, maxFilesPerReport: Number(v) || 0 }))}
            />
            <F
              label="Retention guidance in days (0 = keep everything)"
              type="number"
              value={rules.retentionDays ?? 0}
              onChange={(v) => setRules((o) => ({ ...o, retentionDays: Number(v) || 0 }))}
            />
            <F
              label="Warn about drafts untouched for this many days (0 = off)"
              type="number"
              value={rules.staleDraftDays ?? 0}
              onChange={(v) => setRules((o) => ({ ...o, staleDraftDays: Number(v) || 0 }))}
            />
            <F
              label="Auto-delete Closed findings this many days after closure (0 = off)"
              type="number"
              value={rules.retentionClosedDays ?? 0}
              onChange={(v) => setRules((o) => ({ ...o, retentionClosedDays: Number(v) || 0 }))}
            />
            <F
              label="Auto-delete audit rows older than this many days (0 = off)"
              type="number"
              value={rules.retentionAuditDays ?? 0}
              onChange={(v) => setRules((o) => ({ ...o, retentionAuditDays: Number(v) || 0 }))}
            />
            <F
              label="Maintenance window until (pauses edits for non-managers)"
              type="datetime-local"
              value={rules.maintenanceUntil ? String(rules.maintenanceUntil).slice(0, 16) : ""}
              onChange={(v) => setRules((o) => ({ ...o, maintenanceUntil: v || "" }))}
            />
            <div style={{ display: "grid", gap: 6 }}>
              <ChkOne
                label="Allow project API keys (mtg_…)"
                checked={rules.allowApiKeys !== false}
                onChange={(v) => setRules((o) => ({ ...o, allowApiKeys: v }))}
              />
              <ChkOne
                label="Allow outgoing webhooks"
                checked={rules.allowWebhooks !== false}
                onChange={(v) => setRules((o) => ({ ...o, allowWebhooks: v }))}
              />
            </div>
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              Turning API keys off immediately invalidates every key for this project (session users
              are unaffected). Attachment limits are enforced on upload; retention guidance is
              stamped into exports and backups so your deletion jobs can use it.
            </p>
          </Card>
        </Grid>
      )}
      {section === "branding" && (
        <Grid>
          <Card title="Organisation, branding, digests and compliance">
            <F
              label="Auto-join this project for verified accounts from this email domain (e.g. acme.com)"
              value={rules.autoJoinDomain || ""}
              onChange={(v) => setRules((o) => ({ ...o, autoJoinDomain: v.trim().toLowerCase() }))}
              placeholder="acme.com"
            />
            <F
              label="Public landing page URL (shown on the project page)"
              value={rules.landingPage || ""}
              onChange={(v) => setRules((o) => ({ ...o, landingPage: v }))}
              placeholder="https://acme.com/security"
            />
            <TA
              label="Custom workflow statuses (comma separated, in addition to the standard side exits)"
              value={(rules.customStatuses || []).join(", ")}
              onChange={(v) =>
                setRules((o) => ({
                  ...o,
                  customStatuses: v
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                }))
              }
            />
            <F
              label="Project tags (comma separated)"
              value={(rules.tags || []).join(", ")}
              onChange={(v) =>
                setRules((o) => ({
                  ...o,
                  tags: v
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                }))
              }
            />
            <F
              label="Digest / report branding name"
              value={rules.branding?.name || ""}
              onChange={(v) =>
                setRules((o) => ({ ...o, branding: { ...(o.branding || {}), name: v } }))
              }
              placeholder="Acme Security"
            />
            <F
              label="Branding accent colour (CSS colour)"
              value={rules.branding?.color || ""}
              onChange={(v) =>
                setRules((o) => ({ ...o, branding: { ...(o.branding || {}), color: v } }))
              }
              placeholder="#7c3aed"
            />
            <F
              label="Branding footer line"
              value={rules.branding?.footer || ""}
              onChange={(v) =>
                setRules((o) => ({ ...o, branding: { ...(o.branding || {}), footer: v } }))
              }
            />
            <F
              label="Logo URL (https)"
              value={rules.branding?.logoUrl || ""}
              onChange={(v) =>
                setRules((o) => ({ ...o, branding: { ...(o.branding || {}), logoUrl: v } }))
              }
              placeholder="https://acme.com/logo.svg"
            />
            <F
              label="Executive digest recipient email"
              value={rules.digest?.to || ""}
              onChange={(v) => setRules((o) => ({ ...o, digest: { ...(o.digest || {}), to: v } }))}
              placeholder="ciso@acme.com"
            />
            <Sel
              label="Digest cadence (sent by the server scheduler / Send now)"
              value={rules.digest?.every || ""}
              onChange={(v) =>
                setRules((o) => ({ ...o, digest: { ...(o.digest || {}), every: v } }))
              }
              options={["|Off", "weekly|Weekly", "monthly|Monthly"]}
            />
            <div className="row" style={{ marginTop: 10 }}>
              <Btn onClick={() => ctx.sendProjectDigest(pid)}>Send digest now</Btn>
              <Btn onClick={() => ctx.downloadCompliance(pid, "soc2")}>SOC 2 evidence</Btn>
              <Btn onClick={() => ctx.downloadCompliance(pid, "iso27001")}>ISO 27001 evidence</Btn>
              <Btn onClick={() => ctx.downloadCompliance(pid, "pci")}>PCI evidence</Btn>
            </div>
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              Digests need a mailer on the server (SMTP or Resend env vars - see the deployment
              guide). Evidence packs map live findings and audit rows to framework controls.
            </p>
          </Card>
        </Grid>
      )}
      {section === "advanced" && (
        <Grid>
          <DeepWorkflowCard rules={rules} setRules={setRules} />
          <CustomFieldsCard rules={rules} setRules={setRules} />
          <TemplatesCard rules={rules} setRules={setRules} />
          <Card title="Administration">
            <F
              label="Engagement / client code"
              value={rules.admin?.code || ""}
              onChange={setAdmin("code")}
              placeholder="ACME-2026-014"
            />
            <F
              label="Project timezone (IANA name)"
              value={rules.admin?.timezone || ""}
              onChange={setAdmin("timezone")}
              placeholder="Asia/Kolkata"
            />
            <Sel
              label="Default assignee for new findings"
              value={rules.admin?.defaultAssigneeId || ""}
              onChange={setAdmin("defaultAssigneeId")}
              options={[
                "",
                ...ctx
                  .projectMembers(pid)
                  .map((m) => m.userId + "|" + ctx.userByName(m.userId).name),
              ]}
            />
            <ChkOne
              label="Archive this project (read-only)"
              checked={!!rules.admin?.archived}
              onChange={(v) => setAdmin("archived")(v)}
            />
            <p className="m" style={{ fontSize: 12 }}>
              Archived projects reject changes to findings and assets with a clear message. Members,
              these settings and backups keep working, so unarchiving is one save away.
            </p>
          </Card>
        </Grid>
      )}
      {section === "sharing" && (
        <Grid>
          <ShareLinksCard pid={pid} />
        </Grid>
      )}
      <Btn kind="pri" onClick={() => ctx.saveRules(pid, rules)}>
        Save project settings
      </Btn>
      <p className="m" style={{ marginTop: 10, fontSize: 12.5 }}>
        The API server enforces these on every request: required fields at submit, who-can-report,
        retest before closure, evidence before pass, SLA warnings and escalation, upload limits,
        API-key and webhook switches, cooldowns and archiving.
      </p>
    </>
  );
}

function DeepWorkflowCard({ rules, setRules }) {
  const set = (k) => (v) => setRules((o) => ({ ...o, [k]: v }));
  return (
    <Card title="Advanced workflow - deep customisation">
      <div style={{ display: "grid", gap: 6, marginBottom: 12 }}>
        <ChkOne
          label="SLA deadlines count business days only (skip weekends)"
          checked={!!rules.businessDaysSla}
          onChange={set("businessDaysSla")}
        />
        <ChkOne
          label="Require an assignee before a finding can be marked Fixed"
          checked={!!rules.requireAssigneeBeforeFix}
          onChange={set("requireAssigneeBeforeFix")}
        />
        <ChkOne
          label="Assignee/reporter cannot approve closure of their own finding"
          checked={!!rules.preventSelfApprove}
          onChange={set("preventSelfApprove")}
        />
        <ChkOne
          label="Allow saving drafts"
          checked={rules.allowDrafts !== false}
          onChange={set("allowDrafts")}
        />
        <ChkOne
          label="Notify assignee/reporter on new comments"
          checked={rules.notifyOnComment !== false}
          onChange={set("notifyOnComment")}
        />
        <ChkOne
          label="Derive severity from the CVSS score at submission"
          checked={!!rules.severityFromCvss}
          onChange={set("severityFromCvss")}
        />
      </div>
      <F
        label="Remind when a Fixed finding waits for retest more than this many days (0 = off)"
        type="number"
        value={rules.staleFixedWarnDays ?? 0}
        onChange={(v) => setRules((o) => ({ ...o, staleFixedWarnDays: Number(v) || 0 }))}
      />
      <p className="m" style={{ fontSize: 12 }}>
        Business-day SLAs move every due date in the tracker, dashboard and alerts together. Turning
        drafts off also removes the Save draft button. Every switch here is enforced by the server,
        including for API-key calls.
      </p>
    </Card>
  );
}

function CustomFieldsCard({ rules, setRules }) {
  const [label, setLabel] = useState("");
  const [type, setType] = useState("text");
  const [options, setOptions] = useState("");
  const [required, setRequired] = useState(false);
  const fields = rules.customFields || [];
  const slug = (s) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 30) || "field";
  const add = () => {
    if (!label.trim()) return;
    let key = slug(label);
    let n = 2;
    while (fields.some((f) => f.key === key)) key = slug(label) + "_" + n++;
    setRules((o) => ({
      ...o,
      customFields: [
        ...(o.customFields || []),
        { key, label: label.trim(), type, options, required },
      ],
    }));
    setLabel("");
    setOptions("");
    setRequired(false);
  };
  const remove = (key) =>
    setRules((o) => ({ ...o, customFields: (o.customFields || []).filter((f) => f.key !== key) }));
  return (
    <Card title="Custom report fields">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Extra per-finding fields your team always collects (e.g. “Affected versions”, “Customer
        impact”, “Jira ticket”). They appear in the report editor, can be required at submission,
        show on the finding page and land in every export.
      </p>
      {fields.length === 0 && <p className="m">None defined yet.</p>}
      {fields.map((f) => (
        <p className="folder" key={f.key}>
          {f.label} <span className="p">{f.type}</span>
          {f.required && <span className="p">required</span>}{" "}
          <Btn className="danger" onClick={() => remove(f.key)}>
            Remove
          </Btn>
        </p>
      ))}
      <hr className="sep" />
      <F label="Field label" value={label} onChange={setLabel} placeholder="Customer impact" />
      <Sel
        label="Input type"
        value={type}
        onChange={setType}
        options={["text", "textarea", "number", "select"]}
      />
      {type === "select" && (
        <F
          label="Options (comma separated)"
          value={options}
          onChange={setOptions}
          placeholder="Low, Medium, High"
        />
      )}
      <ChkOne label="Required at submission" checked={required} onChange={setRequired} />
      <Btn kind="pri" onClick={add}>
        Add field
      </Btn>
      <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
        Remember to press “Save project settings” below - field keys are generated from the label
        and never change afterwards.
      </p>
    </Card>
  );
}

function TemplatesCard({ rules, setRules }) {
  const [name, setName] = useState("");
  const [base, setBase] = useState("SQL injection");
  const templates = rules.templates || [];
  const add = () => {
    if (!name.trim()) return;
    setRules((o) => ({
      ...o,
      templates: [
        ...(o.templates || []),
        { name: name.trim(), fields: structuredClone(REPORT_TEMPLATES[base] || {}) },
      ],
    }));
    setName("");
  };
  const remove = (n) =>
    setRules((o) => ({ ...o, templates: (o.templates || []).filter((t) => t.name !== n) }));
  return (
    <Card title="Project report templates">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Templates appear in the report editor’s Template picker alongside the built-ins. Start one
        from a built-in, then edit the prefilled text per report as usual.
      </p>
      {templates.length === 0 && <p className="m">No project templates yet.</p>}
      {templates.map((t) => (
        <p className="folder" key={t.name}>
          {t.name}{" "}
          <Btn className="danger" onClick={() => remove(t.name)}>
            Remove
          </Btn>
        </p>
      ))}
      <hr className="sep" />
      <F label="Template name" value={name} onChange={setName} placeholder="SSRF (internal)" />
      <Sel
        label="Start from built-in"
        value={base}
        onChange={setBase}
        options={Object.keys(REPORT_TEMPLATES)}
      />
      <Btn kind="pri" onClick={add}>
        Add template
      </Btn>
    </Card>
  );
}

export function Queue({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  if (!ctx.projectOf(pid)) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("view", pid)) return <Denied />;
  const revalQ = ctx.reportsIn(pid).filter((r) => r.status === "Revalidation Requested");
  const closureQ = ctx.reportsIn(pid).filter((r) => r.status === "Closure Requested");
  return (
    <>
      <Head
        title="Retest and approvals"
        actions={<Btn onClick={() => ctx.nav("reports/" + pid)}>Reports</Btn>}
      />
      <Grid>
        <Card title="Revalidation requests" className="wide">
          {revalQ.length === 0 ? (
            <p className="m">Queue is clear - nothing waiting for retest.</p>
          ) : (
            <Table
              cols={["Report", "Title", "Requested by", "Reason", "Waiting"]}
              rows={revalQ.map((r) => [
                refCell(r),
                r.title,
                ctx.userByName(r.reval?.by || r.assigneeId).name,
                r.reval?.reason || "-",
                <TimeAgo key="t" iso={r.reval?.at || r.history.at(-1)?.at} />,
              ])}
              onRow={(x) => ctx.nav("report/" + x[0].props["data-id"])}
            />
          )}
        </Card>
        <Card title="Closure approvals" className="wide">
          {closureQ.length === 0 ? (
            <p className="m">No closure requests waiting.</p>
          ) : (
            <Table
              cols={["Report", "Title", "Requested by", "Waiting"]}
              rows={closureQ.map((r) => [
                refCell(r),
                r.title,
                ctx.userByName(r.assigneeId).name,
                <TimeAgo key="t" iso={r.history.at(-1)?.at} />,
              ])}
              onRow={(x) => ctx.nav("report/" + x[0].props["data-id"])}
            />
          )}
        </Card>
      </Grid>
    </>
  );
}
const TimeAgo = ({ iso }) => (
  <span className="m">
    {iso ? Math.max(1, Math.round((Date.now() - new Date(iso)) / 36e5)) + " hours ago" : "-"}
  </span>
);

export function Export({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const proj = ctx.projectOf(pid);
  const [which, setWhich] = useState("All");
  const [summary, setSummary] = useState("");
  const [scope, setScope] = useState("");
  const [methodology, setMethodology] = useState("");
  const [scopeAll, setScopeAll] = useState(false);
  if (!proj) return pid ? <NotFound /> : <NoProject />;
  if (!ctx.can("export", pid)) return <Denied />;
  let rs = ctx.reportsIn(pid);
  if (which === "Open only")
    rs = rs.filter(
      (r) => !["Closed", "Risk Accepted", "Duplicate", "False Positive"].includes(r.status),
    );
  if (which === "Closed only") rs = rs.filter((r) => r.status === "Closed");
  const exportable = ctx.projects.filter((p) => ctx.can("export", p.id)).map((p) => p.id);
  return (
    <>
      <Head
        title="Project report"
        actions={
          <DownloadBar
            projectIds={scopeAll ? exportable : [pid]}
            filter={which}
            texts={{ summary, scope, methodology }}
          />
        }
      />
      <Grid>
        <Card title="Build">
          <Sel
            label="Projects"
            value={scopeAll ? "all" : "one"}
            onChange={(v) => setScopeAll(v === "all")}
            options={["one|This project", "all|All my projects"]}
          />
          <Sel
            label="Findings"
            value={which}
            onChange={setWhich}
            options={["All", "Open only", "Closed only"]}
          />
          <TA label="Executive summary" value={summary} onChange={setSummary} />
          <TA label="Scope" value={scope} onChange={setScope} />
          <TA label="Methodology" value={methodology} onChange={setMethodology} />
        </Card>
        <Card title="Preview">
          <h2 style={{ marginBottom: 6 }}>{proj.name} pentest report</h2>
          <p className="m" style={{ marginBottom: 10 }}>
            Summary, scope, methodology, findings ({rs.length})
          </p>
          <Table
            cols={["ID", "Title", "Severity", "Status"]}
            rows={rs.map((r) => [
              refCell(r),
              r.title,
              <SevPill key="s" sev={r.severity} />,
              <StPill key="st" status={r.status} />,
            ])}
          />
        </Card>
        <Card title="Everything in the ZIP">
          <List
            items={[
              "report.* - this report in PDF, Excel, Word, CSV, JSON, XML, HTML and Markdown",
              "attachments/ - every finding file, organised by project and finding",
              "logs/audit-log.json + .csv - the full audit log",
              "backup/state.json - complete snapshot (members, rules, roles, invites, notifications, key/webhook metadata)",
              "manifest.json + README.txt - contents and counts",
              "Asset credential notes and secrets are never included",
            ]}
          />
          <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
            Choose “Everything (.zip)” in the format picker above.
          </p>
        </Card>
      </Grid>
    </>
  );
}

export function Audit({ param }) {
  const ctx = useApp();
  const pid = param || ctx.projects[0]?.id;
  const [q, setQ] = useState("");
  if (!ctx.projectOf(pid)) return pid ? <NotFound /> : <NoProject />;
  if (!(ctx.can("view_audit", pid) || ctx.can("export", pid))) return <Denied />;
  let entries = ctx.audit.filter((a) => a.projectId === pid);
  if (q) {
    const s = q.toLowerCase();
    entries = entries.filter(
      (a) =>
        ctx.userByName(a.who).name.toLowerCase().includes(s) ||
        a.action.toLowerCase().includes(s) ||
        String(a.item).toLowerCase().includes(s),
    );
  }
  const shown = entries.slice(0, 60);
  return (
    <>
      <Head
        title="Audit log"
        muted={`${entries.length} entr${entries.length === 1 ? "y" : "ies"}`}
        actions={
          <>
            <Btn onClick={() => ctx.exportAuditLog(pid, "csv")}>Export CSV</Btn>
            <Btn onClick={() => ctx.exportAuditLog(pid, "json")}>Export JSON</Btn>
          </>
        }
      />
      <input
        className="audit-filter"
        placeholder="Filter by member, report or action"
        aria-label="Filter the audit log"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <p className="m" style={{ fontSize: 12, margin: "8px 0 12px" }}>
        Showing {shown.length} of {entries.length} loaded entries, newest first. The export buttons
        download the complete log for this project straight from the server.
      </p>
      {shown.length === 0 ? (
        <p className="m">No entries match that filter.</p>
      ) : (
        <div className="audit-rows">
          {shown.map((a, i) => {
            const who = ctx.userByName(a.who);
            return (
              <div className="audit-row" key={i}>
                <span className="audit-time">
                  <span className="mono">
                    {new Date(a.at).toLocaleString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  <TimeAgo iso={a.at} />
                </span>
                <span className="audit-who">
                  <b>{who.name}</b>
                  {who.email ? <span className="m">{who.email}</span> : null}
                </span>
                <span className="audit-action">
                  {a.action}
                  {a.item ? <span className="m"> · {a.item}</span> : null}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

export function Notifications() {
  const ctx = useApp();
  const mine = ctx.notifications.filter((n) => n.userId === ctx.user.id);
  return (
    <>
      <Head
        title="Notifications"
        muted={mine.length ? `${mine.filter((n) => !n.read).length} unread` : ""}
        actions={
          mine.length ? <Btn onClick={() => ctx.markAllRead()}>Mark all read</Btn> : undefined
        }
      />
      {mine.length === 0 ? (
        <Empty
          title="Nothing here yet"
          note="Activity on your projects - comments, status changes, invites - lands here."
        />
      ) : (
        <div className="list-rows">
          {mine.map((n) => {
            const rep = n.reportId ? ctx.reports.find((r) => r.id === n.reportId) : null;
            return (
              <button
                type="button"
                key={n.id}
                className={"list-row notif-row" + (n.read ? "" : " unread")}
                onClick={() => {
                  ctx.markRead(n.id);
                  if (rep) ctx.nav("report/" + rep.id);
                }}
              >
                <span className="dot" aria-hidden="true" />
                <span className="grow">{n.text}</span>
                {rep && <span className="mono m">{rep.refId}</span>}
                <TimeAgo iso={n.at} />
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

export function Profile() {
  const ctx = useApp();
  const u = ctx.user;
  const [form, setForm] = useState({
    name: u.name,
    jobRole: u.jobRole,
    org: u.org,
    tz: u.tz,
    skills: u.skills,
  });
  const [avatarData, setAvatarData] = useState(null);
  const [showGuestId, setShowGuestId] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const set = (k) => (v) => setForm((o) => ({ ...o, [k]: v }));
  const mine = ctx.reports.filter((r) => r.reporterId === u.id).length;
  const closed = ctx.reports.filter((r) => r.closedAt && r.assigneeId === u.id).length;
  const onAvatar = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 300000) return ctx.say("Avatar must be under 300 KB", true);
    setAvatarData(await fileToB64(file));
  };
  const save = async () => {
    await ctx.updateProfile({ ...form, ...(avatarData ? { avatar: avatarData } : {}) });
    setAvatarData(null);
  };
  return (
    <>
      <Head
        title="Profile"
        actions={
          <Btn kind="pri" onClick={save}>
            Save profile
          </Btn>
        }
      />
      <Grid>
        <Card title="About you">
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
            {avatarData ? (
              <img
                src={avatarData}
                alt="avatar"
                style={{ width: 64, height: 64, borderRadius: "50%", objectFit: "cover" }}
              />
            ) : (
              <Avatar u={u} big />
            )}
            <input type="file" accept="image/*" onChange={onAvatar} style={{ width: "auto" }} />
          </div>
          <F label="Name" value={form.name} onChange={set("name")} />
          <Sel
            label="Job role"
            value={form.jobRole}
            onChange={set("jobRole")}
            options={["Pentester", "Developer", "Project Manager", "QA", "Other"]}
          />
          <F label="Organization" value={form.org} onChange={set("org")} />
          <F label="Timezone" value={form.tz} onChange={set("tz")} />
          <F label="Skills" value={form.skills} onChange={set("skills")} />
        </Card>
        {u.isGuest && (
          <Card title="Guest workspace">
            <p className="m" style={{ marginBottom: 6 }}>
              Your guest ID (hidden until you tap View - you need it to resume this workspace in
              this browser):
            </p>
            <p className="row" style={{ marginBottom: 12 }}>
              <span className="mono">
                {showGuestId ? u.id : "••••••••" + String(u.id).slice(-4)}
              </span>
              <Btn onClick={() => setShowGuestId((v) => !v)}>{showGuestId ? "Hide" : "View"}</Btn>
            </p>
            <p className="m" style={{ fontSize: 12.5, marginBottom: 14 }}>
              Everything here is stored only in this browser's local storage. It does not sync to a
              server, and backup destinations need a real account. Signing out keeps the data;
              erasing deletes it forever.
            </p>
            <div className="row">
              <Btn
                onClick={() =>
                  navigator.clipboard?.writeText(u.id).then(
                    () => ctx.say("Guest ID copied"),
                    () => ctx.say("Copy failed", true),
                  )
                }
              >
                Copy guest ID
              </Btn>
              <Btn onClick={() => ctx.signOut()}>Sign out of guest</Btn>
              <Btn
                kind="danger"
                onClick={() => {
                  if (!confirmErase) {
                    setConfirmErase(true);
                    return;
                  }
                  ctx.eraseGuestData();
                }}
              >
                {confirmErase ? "Click again to erase permanently" : "Erase guest data"}
              </Btn>
            </div>
          </Card>
        )}
        <Card title="Your work">
          <List
            items={[
              `Projects: ${ctx.projects.length}`,
              `Reports filed: ${mine}`,
              `Items closed: ${closed}`,
            ]}
          />
          <Btn onClick={() => ctx.nav("settings")}>Settings</Btn>
        </Card>
      </Grid>
    </>
  );
}

// Settings is a long page of independent cards. Presenting it as one scroll
// buried the thing a person came for; these are the groups, each selected
// from the strip at the top. Selecting one remembers the choice so a refresh
// lands where the user was, and the deep link (?tab=storage) works too.
const SETTINGS_SECTIONS = [
  {
    id: "personal",
    icon: "user",
    label: "Personal",
    note: "Where sign-in lands, your appearance and your notification switches.",
  },
  {
    id: "notifications",
    icon: "bell",
    label: "Notifications",
    note: "Per-kind switches, quiet hours and the advanced notification settings.",
  },
  {
    id: "account",
    icon: "lock",
    label: "Account & security",
    note: "Sessions and the sign-in providers you can use.",
  },
  {
    id: "activity",
    icon: "history",
    label: "Security & activity",
    note: "Security signals, login history and your recent activity.",
  },
  {
    id: "storage",
    icon: "storage",
    label: "Storage",
    note: "What attachments use, what happens when the space runs out, and your own backup destination.",
  },
  {
    id: "api",
    icon: "keys",
    label: "API keys",
    note: "Create and revoke the mtg_ keys that call the API for you.",
  },
  {
    id: "webhooks",
    icon: "webhook",
    label: "Webhooks & connectors",
    note: "Outbound webhooks and the CVE connector.",
  },
  {
    id: "ai",
    icon: "sparkles",
    label: "AI assistant",
    note: "Migi: free AI drafting for findings, and the terms for each provider.",
  },
  {
    id: "backups",
    icon: "cloud",
    label: "Backups",
    note: "Destinations your data can be backed up to.",
  },
  {
    id: "data",
    icon: "download",
    label: "Data & export",
    note: "Take a full export, or send one to a destination you control.",
  },
  {
    id: "system",
    icon: "settings",
    label: "System & danger zone",
    note: "How sign-in and live updates work, then sign-out and account deletion.",
  },
];

// Old deep links kept working: an earlier link to a section that has been
// split points at the closest surviving one.
const SETTINGS_ALIASES = {
  integrations: "api",
  system: "system",
};

const SETTINGS_KEY = "mitigo-settings-section";

function resolveSettingsSection(id) {
  if (!id) return "";
  if (SETTINGS_SECTIONS.some((s) => s.id === id)) return id;
  const alias = SETTINGS_ALIASES[id];
  return alias && SETTINGS_SECTIONS.some((s) => s.id === alias) ? alias : "";
}

function initialSettingsSection() {
  try {
    const fromUrl = resolveSettingsSection(new URLSearchParams(window.location.search).get("tab"));
    if (fromUrl) return fromUrl;
    const saved = resolveSettingsSection(window.localStorage.getItem(SETTINGS_KEY));
    if (saved) return saved;
  } catch {
    /* storage or URL unavailable: fall through to the first section */
  }
  return SETTINGS_SECTIONS[0].id;
}

export function Settings() {
  const ctx = useApp();
  const [keyName, setKeyName] = useState("");
  const [keyExpires, setKeyExpires] = useState("");
  const [keyScope, setKeyScope] = useState("full");
  const [keyIps, setKeyIps] = useState("");
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState(["status change", "closure"]);
  const [hookFormat, setHookFormat] = useState("generic");
  const [hookSecret, setHookSecret] = useState("");
  const [newKey, setNewKey] = useState(null);
  const [showApi, setShowApi] = useState(false);
  const [section, setSection] = useState(initialSettingsSection);
  const pid = ctx.projects[0]?.id;
  const pick = (id) => {
    setSection(id);
    try {
      window.localStorage.setItem(SETTINGS_KEY, id);
      const u = new URL(window.location.href);
      u.searchParams.set("tab", id);
      window.history.replaceState(null, "", u.toString());
    } catch {
      /* history unavailable: the in-memory selection still applies */
    }
  };
  const current = SETTINGS_SECTIONS.find((s) => s.id === section) || SETTINGS_SECTIONS[0];
  return (
    <>
      <Head
        title="Settings"
        section={{
          sections: SETTINGS_SECTIONS,
          value: section,
          onChange: pick,
          label: "Settings sections",
        }}
      />
      <p className="m set-note">{current.note}</p>
      {section === "personal" && (
        <Grid>
          <Card title="Where sign-in lands">
            <Sel
              label="Open after sign-in"
              value={ctx.user.prefs.homeProjectId || ""}
              onChange={(v) => ctx.setPrefs({ homeProjectId: v || "" })}
              options={["|Dashboard (default)", ...ctx.projects.map((pr) => pr.id + "|" + pr.name)]}
            />
            <Sel
              label="Also email me notifications"
              value={ctx.user.prefs.email === true ? "on" : "off"}
              onChange={(v) => ctx.setPrefs({ email: v === "on" })}
              options={["on|Yes, email me", "off|No, in-app only"]}
            />
            <Sel
              label="Email digest frequency"
              value={ctx.user.prefs.digestFreq || ""}
              onChange={(v) => ctx.setPrefs({ digestFreq: v || "" })}
              options={[
                "|Immediately (per event)",
                "daily|Daily digest",
                "weekly|Weekly digest",
                "off|Off",
              ]}
            />
            <p className="m" style={{ fontSize: 12 }}>
              These apply to you alone. Per-kind switches and quiet hours live in{" "}
              <b>Notifications, advanced</b> on this page.
            </p>
          </Card>
          <AppearanceCard />
        </Grid>
      )}
      {section === "notifications" && (
        <Grid>
          <AdvancedUserCard />
        </Grid>
      )}
      {section === "account" && (
        <Grid>
          <SecurityCard />
          <AccountsCard />
        </Grid>
      )}
      {section === "activity" && (
        <Grid>
          <SecuritySignalsCard />
          <LoginHistoryCard />
          <ActivityCard />
        </Grid>
      )}
      {section === "api" && (
        <Grid>
          <Card title="API keys">
            <F label="Key name" value={keyName} onChange={setKeyName} />
            <F label="Expires (optional)" type="date" value={keyExpires} onChange={setKeyExpires} />
            <Sel
              label="Scope"
              value={keyScope}
              onChange={setKeyScope}
              options={[
                "full|Full access (project endpoints)",
                "read|Read only",
                "comment|Read + comment",
              ]}
            />
            <F
              label="Allowed IPs (comma separated, blank = any)"
              value={keyIps}
              onChange={setKeyIps}
              placeholder="203.0.113.10, 198.51.100.4"
            />
            <div className="row" style={{ marginBottom: 12 }}>
              <Btn
                onClick={async () => {
                  const t = await ctx.createApiKey(pid, keyName, {
                    expiresAt: keyExpires ? new Date(keyExpires + "T23:59:59").toISOString() : "",
                    scopes: keyScope,
                    allowedIps: keyIps,
                  });
                  if (t) {
                    setNewKey(t);
                    setKeyName("");
                  }
                }}
              >
                Create API key
              </Btn>
              <Btn onClick={() => setShowApi(true)}>API docs</Btn>
              <Btn go="api-center">API &amp; health page</Btn>
            </div>
            {newKey && (
              <p style={{ color: "var(--lime)", fontSize: 13, marginBottom: 10 }}>
                Copy now, shown once: <code>{newKey}</code>
              </p>
            )}
            {!!ctx.apiKeys.length && (
              <Table
                cols={["Name", "Key", "Scope", "Expires", "Created", "Last used", ""]}
                rows={ctx.apiKeys.map((k) => [
                  k.name,
                  <code key="c">{k.prefix}…</code>,
                  k.scopes || "full",
                  k.expiresAt ? new Date(k.expiresAt).toLocaleDateString("en-GB") : "Never",
                  new Date(k.createdAt).toLocaleDateString("en-GB"),
                  k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleDateString("en-GB") : "Never",
                  <Btn key="b" className="danger" onClick={() => ctx.revokeApiKey(k.id)}>
                    Revoke
                  </Btn>,
                ])}
              />
            )}
          </Card>
        </Grid>
      )}
      {section === "webhooks" && (
        <Grid>
          <Card title="Outbound webhooks">
            <F
              label="Webhook URL"
              value={hookUrl}
              onChange={setHookUrl}
              placeholder="https://hooks.example.com/mitigo"
            />
            <Sel
              label="Payload format"
              value={hookFormat}
              onChange={setHookFormat}
              options={[
                "generic|Generic JSON",
                "slack|Slack incoming webhook",
                "teams|Microsoft Teams webhook",
                "discord|Discord webhook",
              ]}
            />
            <F
              label="Signing secret (optional)"
              type="password"
              value={hookSecret}
              onChange={setHookSecret}
              placeholder="If set, deliveries carry X-Mitigo-Signature: sha256=…"
            />
            <div
              style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginBottom: 12 }}
            >
              {["status change", "closure", "report created", "comment", "sla breach"].map((ev) => (
                <ChkOne
                  key={ev}
                  label={ev}
                  checked={hookEvents.includes(ev)}
                  onChange={(on) =>
                    setHookEvents(
                      hookEvents.includes(ev)
                        ? hookEvents.filter((x) => x !== ev)
                        : [...hookEvents, ev],
                    )
                  }
                />
              ))}
            </div>
            <div className="row">
              <Btn
                onClick={() => {
                  ctx.addWebhook(hookUrl, pid, hookEvents, hookFormat, hookSecret);
                  setHookUrl("");
                  setHookSecret("");
                }}
              >
                Add webhook
              </Btn>
            </div>
            {!!ctx.webhooks.length && (
              <List
                items={ctx.webhooks.map((w) => (
                  <span key={w.id}>
                    {w.url}{" "}
                    <span className="m">
                      ({w.events} · {w.format || "generic"}
                      {w.hasSigningSecret ? " · signed" : ""})
                    </span>{" "}
                    <Btn
                      onClick={async () => {
                        const out = await ctx.testWebhook(w.id);
                        if (out)
                          ctx.say(
                            out.message || (out.ok ? "Delivered" : "Delivery failed"),
                            !out.ok,
                          );
                      }}
                    >
                      Test
                    </Btn>{" "}
                    <Btn className="danger" onClick={() => ctx.removeWebhook(w.id)}>
                      Remove
                    </Btn>
                  </span>
                ))}
              />
            )}
            <p className="m" style={{ fontSize: 12, marginTop: 8 }}>
              Webhooks fire for real now: status changes, closures, new findings and SLA breaches
              POST a JSON payload ({`{tool, event, at, projectId, data}`} for Generic, or
              Slack/Teams/Discord-shaped messages) with automatic retries on failure.
            </p>
          </Card>
          <ConnectorsCard />
        </Grid>
      )}
      {section === "ai" && (
        <Grid>
          <AiSettingsCard />
        </Grid>
      )}
      {section === "backups" && (
        <Grid>
          <BackupConnectionsCard />
        </Grid>
      )}
      {section === "storage" && (
        <Grid>
          <StorageCard />
        </Grid>
      )}
      {section === "data" && (
        <Grid>
          <ExportEverythingCard />
          <DeveloperCard />
        </Grid>
      )}
      {section === "system" && (
        <Grid>
          <Card title="System & danger zone">
            <List
              items={[
                "Sign in with Google, Microsoft or an emailed code - there is no Mitigo password to leak",
                "Live updates: chat, status changes and notifications appear at once",
                "Permissions and workflow rules are enforced by the server, not just hidden in the page",
                "Signing out ends this session everywhere; deleting your account is reviewed by an operator before anything is removed",
              ]}
            />
          </Card>
          <Card title="Danger zone">
            <div className="row">
              <Btn
                onClick={() => {
                  download(
                    "mitigo-my-data.json",
                    JSON.stringify(
                      ctx.data,
                      (key, value) => (key === "creds" || key === "token" ? undefined : value),
                      2,
                    ),
                    "application/json",
                  );
                  ctx.say("Your data exported as JSON");
                }}
              >
                Export my data
              </Btn>
              <Btn onClick={() => ctx.exportMyData()}>Server-side export</Btn>
              <Btn onClick={() => ctx.testMyDigest()}>Send test digest</Btn>
              <Btn onClick={() => ctx.signOut()}>Sign out</Btn>
              <Btn
                className="danger"
                onClick={() => {
                  const c = prompt(
                    "Delete your account? Type DELETE to flag it for an admin to complete.",
                  );
                  if (c) ctx.deleteMyAccount(c);
                }}
              >
                Request account deletion
              </Btn>
            </div>
          </Card>
        </Grid>
      )}
      {showApi && (
        <Modal title="Mitigo REST API" onClose={() => setShowApi(false)}>
          <p className="m" style={{ marginBottom: 10 }}>
            All endpoints require your signed-in session as an <code>Authorization: Bearer</code>{" "}
            token.
          </p>
          <List
            items={[
              "GET /api/state - everything visible to you",
              "GET /api/me, PATCH /api/me - profile",
              "POST /api/projects - create project",
              "POST /api/projects/:pid/reports - create report (rules enforced)",
              "POST /api/reports/:ref/fix · closure · revalidation · approve · reject · side",
              "POST /api/reports/:ref/comments · files, GET /api/files/:id",
              "PATCH /api/projects/:pid/rules - PM rules",
              "GET /api/audit - full audit log across your projects",
              "GET/POST/PATCH/DELETE /api/me/connections · POST …/test · POST …/run - backup destinations (VPS/S3/WebDAV)",
              "API keys (mtg_…) work on the project endpoints above, scoped to their project",
              "Pages: /graph/:id (D3 finding graph) · /timeline/:id (D3 lifecycle timeline)",
            ]}
          />
        </Modal>
      )}
    </>
  );
}

function ShareLinksCard({ pid }) {
  const ctx = useApp();
  const [links, setLinks] = React.useState([]);
  const load = () =>
    ctx
      .listShareLinks(pid)
      .then((r) => setLinks(r.links || []))
      .catch(() => {});
  React.useEffect(() => {
    load();
  }, [pid]);
  return (
    <Card title="Share links">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        Expiring read-only links for clients and auditors. Tokens are stored hashed; a link shows
        only a sanitised summary (no comments, files or credentials) and stops working at expiry or
        on revoke.
      </p>
      <div className="row" style={{ marginBottom: 10 }}>
        <Btn
          onClick={async () => {
            await ctx.createShareLink("project", { pid, days: 7 });
            load();
          }}
        >
          Create project link (7 days)
        </Btn>
      </div>
      {links.length === 0 ? (
        <p className="m">
          No share links yet. Report-level links can be created from any finding page (Share link
          button).
        </p>
      ) : (
        <Table
          cols={["Scope", "Target", "Expires", "Created", ""]}
          rows={links.map((l) => [
            l.scope || l.kind,
            l.report_id || l.refId ? l.report_id || l.refId : "Whole project",
            l.expires_at || l.expiresAt
              ? new Date(l.expires_at || l.expiresAt).toLocaleDateString("en-GB")
              : "-",
            l.created_at || l.createdAt
              ? new Date(l.created_at || l.createdAt).toLocaleDateString("en-GB")
              : "-",
            <Btn
              key="r"
              className="danger"
              onClick={async () => {
                await ctx.revokeShareLink(l.id);
                load();
              }}
            >
              Revoke
            </Btn>,
          ])}
        />
      )}
    </Card>
  );
}

function LoginHistoryCard() {
  const ctx = useApp();
  const [events, setEvents] = React.useState([]);
  const [pass, setPass] = React.useState(null);
  React.useEffect(() => {
    ctx
      .myLoginHistory()
      .then(setEvents)
      .catch(() => {});
    ctx
      .passkeyStatus()
      .then(setPass)
      .catch(() => {});
  }, []);
  return (
    <Card title="Recent sign-ins and passkeys">
      {pass && (
        <p className="m" style={{ marginBottom: 8 }}>
          Passkey sign-in is not implemented in this build. Sign-in is by emailed code or magic link
          (Supabase Auth email) or a Google/Microsoft account if that provider is enabled on the
          project.
        </p>
      )}
      {events.length === 0 ? (
        <p className="m">
          No sign-in history recorded yet (history starts recording once the login-events table
          migration is applied).
        </p>
      ) : (
        <Table
          cols={["When", "Event", "Device / browser"]}
          rows={events
            .slice(0, 10)
            .map((e) => [
              new Date(e.at || e.created_at).toLocaleString("en-GB"),
              e.kind || "sign-in",
              e.ua || e.device_name || "This browser",
            ])}
        />
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <Btn onClick={() => ctx.signOutEverywhere()}>Sign out everywhere</Btn>
      </div>
    </Card>
  );
}

// Fast security signal: the detector in detect.js ranked over this account's
// own sign-in and activity history. Shown above the raw logs because it is the
// thing someone actually needs to notice first - a new device, two networks in
// minutes, a burst of actions, or a permission change.
const SIGNAL_COLORS = {
  high: "var(--red)",
  medium: "var(--amber, var(--pur))",
  low: "var(--muted, var(--pur))",
};
function SecuritySignalsCard() {
  const ctx = useApp();
  const [data, setData] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => {
    setBusy(true);
    ctx
      .mySecuritySignals()
      .then((d) => {
        setData(d);
        setBusy(false);
      })
      .catch(() => setBusy(false));
  }, []);
  React.useEffect(() => {
    load();
  }, []);
  const level = data?.level || "clear";
  const levelText =
    {
      clear: "Nothing unusual detected",
      elevated: "Something worth a look",
      high: "Investigate now",
      critical: "Investigate now",
    }[level] || "Nothing unusual detected";
  const levelColor =
    level === "clear"
      ? "var(--lime)"
      : level === "elevated"
        ? "var(--amber, var(--pur))"
        : "var(--red)";
  return (
    <Card title="Security signals" sub="fast checks over your own sign-in and activity history">
      {!data && busy && <p className="m">Running checks…</p>}
      {data && (
        <>
          <p style={{ color: levelColor, fontWeight: 600, marginBottom: 6 }}>
            {levelText} · score {data.score ?? 0}/100
          </p>
          <p className="m" style={{ fontSize: 12, marginBottom: 8 }}>
            {data.summary?.signInsLast24h ?? 0} sign-in(s) in the last 24h ·{" "}
            {data.summary?.knownDevices ?? 0} known device(s) ·{" "}
            {data.summary?.distinctNetworks ?? 0} network(s) · {data.summary?.actionsLast24h ?? 0}{" "}
            action(s) in the last 24h
            {data.guest ? " · guest mode (this browser only)" : ""}
          </p>
          {(data.signals || []).length === 0 ? (
            <p className="m">
              No anomalies found in the last {data.summary?.windowDays ?? 30} days.
            </p>
          ) : (
            <Table
              cols={["Severity", "What we saw", "When"]}
              rows={(data.signals || []).map((s) => [
                <span
                  key="s"
                  style={{ color: SIGNAL_COLORS[s.severity] || "inherit", fontWeight: 600 }}
                >
                  {String(s.severity).toUpperCase()}
                </span>,
                <span key="t">
                  <b>{s.title}</b>
                  <br />
                  <span className="m" style={{ fontSize: 12 }}>
                    {s.detail}
                  </span>
                </span>,
                s.at ? new Date(s.at).toLocaleString("en-GB") : "—",
              ])}
            />
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <Btn onClick={load} disabled={busy}>
              {busy ? "Checking…" : "Re-run checks"}
            </Btn>
          </div>
        </>
      )}
    </Card>
  );
}

// Human labels for the activity kinds the server records, so the log reads
// like a sentence ("created an invite") rather than a code.
const ACTIVITY_LABELS = {
  "sign-in": "Signed in",
  "data-export": "Downloaded your data export",
  "deletion-request": "Requested account deletion",
  "sign-out-everywhere": "Signed out everywhere",
  "avatar-changed": "Changed your avatar",
  "email-change-requested": "Requested an email change",
  "project-created": "Created a project",
  "project-deleted": "Deleted a project",
  "invite-created": "Created an invite",
  "invite-revoked": "Revoked an invite",
  "invite-accepted": "Accepted an invite",
  "join-approved": "Approved a join request",
  "join-rejected": "Rejected a join request",
  "join-requested": "Asked to join a project",
  "member-changed": "Changed a member",
  "member-removed": "Removed a member",
  "api-key-created": "Created an API key",
  "api-key-revoked": "Revoked an API key",
  "webhook-created": "Added a webhook",
  "webhook-deleted": "Removed a webhook",
  "rules-changed": "Changed project rules",
  "report-created": "Filed a finding",
  "report-deleted": "Deleted a finding",
  "backup-destination-added": "Added a backup destination",
  "backup-destination-removed": "Removed a backup destination",
  "backup-run": "Ran a backup",
  "org-created": "Created an organisation",
};

function ActivityCard() {
  const ctx = useApp();
  const [events, setEvents] = React.useState([]);
  const [busy, setBusy] = React.useState(false);
  const load = () => {
    ctx
      .myActivity()
      .then(setEvents)
      .catch(() => {});
  };
  React.useEffect(() => {
    load();
  }, []);
  return (
    <Card title="Your activity log" sub="what this account did, with the time of each event">
      <p className="m" style={{ fontSize: 12.5, marginBottom: 10 }}>
        A record of your own sign-ins and changes, so you can confirm nothing happened that you did
        not do. Only you can see this list. If something looks wrong, sign out everywhere and change
        your password.
      </p>
      {events.length === 0 ? (
        <p className="m">No activity recorded yet.</p>
      ) : (
        <Table
          cols={["When", "What", "Detail"]}
          rows={events
            .slice(0, 50)
            .map((e) => [
              new Date(e.at || e.created_at || 0).toLocaleString("en-GB"),
              ACTIVITY_LABELS[e.kind] || e.kind,
              e.detail || "-",
            ])}
        />
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <Btn
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            load();
            setBusy(false);
          }}
        >
          {busy ? "Refreshing…" : "Refresh"}
        </Btn>
      </div>
    </Card>
  );
}

export function Search() {
  const ctx = useApp();
  const q = (ctx.searchQ || "").trim().toLowerCase();
  const rs = q
    ? ctx.reports.filter(
        (r) =>
          r.title.toLowerCase().includes(q) ||
          r.type.toLowerCase().includes(q) ||
          r.cwe.toLowerCase().includes(q) ||
          r.refId.toLowerCase().includes(q),
      )
    : [];
  const assets = q ? ctx.assets.filter((a) => a.name.toLowerCase().includes(q)) : [];
  const members = q
    ? Object.values(ctx.users).filter(
        (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
      )
    : [];
  const total = rs.length + assets.length + members.length;
  return (
    <>
      <Head title="Search" muted={q ? `“${ctx.searchQ}”` : "type in the box at the top right"} />
      <p className="m" style={{ fontSize: 12.5, marginBottom: 14 }}>
        Searching reports by title, type, CWE and reference; assets by name; people by name and
        email. Press Enter in the top search box to search again.
      </p>
      {!q ? (
        <p className="m">Nothing to show yet - enter a term in the top search box.</p>
      ) : total === 0 ? (
        <p className="m">No reports, assets or people match “{ctx.searchQ}”.</p>
      ) : (
        <>
          {rs.length > 0 && (
            <section className="dsec">
              <h2>Reports</h2>
              <div className="list-rows">
                {rs.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className="list-row search-row"
                    onClick={() => ctx.nav("report/" + r.id)}
                  >
                    <span className="mono m">{r.refId}</span>
                    <span className="grow">{r.title}</span>
                    <SevPill sev={r.severity} />
                    <StPill status={r.status} />
                  </button>
                ))}
              </div>
            </section>
          )}
          {assets.length > 0 && (
            <section className="dsec">
              <h2>Assets</h2>
              <div className="list-rows">
                {assets.map((a) => (
                  <div className="list-row" key={a.id}>
                    <span className="grow">{a.name}</span>
                    <span className="m">{a.type}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          {members.length > 0 && (
            <section className="dsec">
              <h2>People</h2>
              <div className="list-rows">
                {members.map((m) => (
                  <div className="list-row" key={m.id}>
                    <Avatar u={m} />
                    <span className="grow">{m.name}</span>
                    <span className="m">{m.jobRole || m.email}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}

export function EmptyState() {
  const ctx = useApp();
  return (
    <>
      <Head title="Projects" />
      <Empty
        title="No projects yet"
        note="Create a project or open an invite link to start."
        cta="Create project"
        go="projects"
      />
    </>
  );
}
