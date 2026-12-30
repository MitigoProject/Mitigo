// Project access & confidentiality rules, shared by the API server
// (api.server.js), the guest engine (guest.js) and the UI so the three can
// never drift. Settings live in the per-project rules JSON (rules.data.access)
// so no schema change is needed.
//
//   visibility:      'private'    members only (the historic behaviour)
//                    'signed_in'  any signed-in Mitigo user, read-only
//                    'public'     anyone, read-only; guests (no account)
//                                 only when guestAccess is on
//   confidentiality: 'public'      no ceiling
//                    'internal'    visibility capped at 'signed_in'
//                    'confidential' visibility forced to 'private'
//
// Members always keep full access through their role permissions; visibility
// only governs non-members.

export const ACCESS_VISIBILITIES = ["private", "signed_in", "public"];
export const CONFIDENTIALITIES = ["public", "internal", "confidential"];
export const DEFAULT_ACCESS = {
  visibility: "private",
  guestAccess: false,
  confidentiality: "internal",
};

export const VISIBILITY_LABELS = {
  private: "Members only",
  signed_in: "Any signed-in user",
  public: "Anyone (public)",
};
export const CONFIDENTIALITY_LABELS = {
  public: "Public",
  internal: "Internal",
  confidential: "Confidential",
};

// Merge partial input over the current settings, then apply confidentiality
// ceilings. Unknown values fall back to the safest defaults.
export function normalizeAccess(input, cur) {
  const src = {
    ...DEFAULT_ACCESS,
    ...(cur || {}),
    ...(input && typeof input === "object" ? input : {}),
  };
  let confidentiality = CONFIDENTIALITIES.includes(src.confidentiality)
    ? src.confidentiality
    : "internal";
  let visibility = ACCESS_VISIBILITIES.includes(src.visibility) ? src.visibility : "private";
  if (confidentiality === "confidential") visibility = "private";
  else if (confidentiality === "internal" && visibility === "public") visibility = "signed_in";
  const guestAccess = visibility === "public" ? !!src.guestAccess : false;
  return { visibility, guestAccess, confidentiality };
}

export const accessOf = (rules) => normalizeAccess(rules?.access);

// Can a non-member viewer see this project (read-only)?
// viewer: { signedIn: boolean } - false for anonymous visitors and guests
// browsing without an account; true for any authenticated user.
export function canViewNonMember(access, viewer) {
  const a = normalizeAccess(access);
  if (a.confidentiality === "confidential") return false;
  if (a.visibility === "private") return false;
  if (a.visibility === "signed_in") return !!viewer?.signedIn;
  return a.guestAccess || !!viewer?.signedIn;
}

export const sameAccess = (a, b) => {
  const x = normalizeAccess(a),
    y = normalizeAccess(b);
  return (
    x.visibility === y.visibility &&
    x.guestAccess === y.guestAccess &&
    x.confidentiality === y.confidentiality
  );
};

// One-line human summary of the effective access, for settings UI and cards.
export function accessSummary(access) {
  const a = normalizeAccess(access);
  if (a.confidentiality === "confidential")
    return `${VISIBILITY_LABELS.private} - marked Confidential, never shared beyond members`;
  if (a.visibility === "private")
    return `${VISIBILITY_LABELS.private} - only project members can see this project`;
  if (a.visibility === "signed_in")
    return "Any signed-in Mitigo user can view it read-only - guests and anonymous visitors cannot";
  return a.guestAccess
    ? "Anyone on the internet can view it read-only, including guests with no account"
    : "Anyone with a Mitigo account can view it read-only - guests and anonymous visitors cannot";
}

// The fields a public (non-member) viewer may see for one finding. Deliberately
// excludes impact, steps, PoC, remediation, description, comments, files and
// custom details: those stay inside the membership boundary.
export function publicReportSummary(r) {
  return {
    refId: r.refId ?? r.ref_id ?? null,
    title: r.title || "",
    severity: r.severity || "",
    status: r.status || "",
    type: r.type || "",
    cve: r.cve || "",
    cvss: r.cvss || "",
    createdAt: r.createdAt ?? r.created_at ?? null,
    closedAt: r.closedAt ?? r.closed_at ?? null,
  };
}
