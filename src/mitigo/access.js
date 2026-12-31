















export const ACCESS_VISIBILITIES = ["private", "signed_in", "public"];
export const JOIN_POLICIES = ["invite", "link", "request"];
export const CONFIDENTIALITIES = ["public", "internal", "confidential"];
export const DEFAULT_ACCESS = {
  visibility: "private",
  guestAccess: false,
  confidentiality: "internal",
  // How a non-member can become a member:
  //   invite  - only with an email-bound invite sent by a manager (default)
  //   link    - invite link (or open join link) grants access to anyone holding it
  //   request - anyone can ask to join; a manager approves the request
  joinPolicy: "invite",
};

export const JOIN_POLICY_LABELS = {
  invite: "Invite only",
  link: "Anyone with the link can join",
  request: "People can request to join",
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
  const joinPolicy = JOIN_POLICIES.includes(src.joinPolicy) ? src.joinPolicy : "invite";
  return { visibility, guestAccess, confidentiality, joinPolicy };
}

export const accessOf = (rules) => normalizeAccess(rules?.access);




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
    x.confidentiality === y.confidentiality &&
    x.joinPolicy === y.joinPolicy
  );
};


export function joinSummary(access) {
  const a = normalizeAccess(access);
  if (a.joinPolicy === "link") return "Anyone with the join link can join as a member";
  if (a.joinPolicy === "request") return "Signed-in users can request to join; a manager approves";
  return "Invite only - a manager sends an invite link bound to an email";
}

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
