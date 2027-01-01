// API key authorization policy.
//
// An API key is a project credential with a scope, not a session. The table
// below is a default-deny allowlist: a key may only reach a route that is
// listed for its scope, and only for its own project. Anything not listed is
// refused with 403, including routes added later - a new endpoint is denied to
// API keys until it is deliberately added here.
//
// Scopes:
//   read    - project data reads inside the key's project (branding, audit,
//             compliance pack, versions, watchers)
//   comment - read, plus the two routes that create a comment or a comment
//             reaction
//   full    - every project data route application roles use (reports, report
//             lifecycle, comments, assets, files), with the existing per-role
//             permission checks still applied, minus the credential and
//             identity routes: a key can never mint or revoke another key,
//             invite or admit a member, change roles, transfer, clone or
//             archive a project, edit project rules or branding, create share
//             links (they escape the key checks), register webhooks or read
//             the raw /api/state blob. Those stay session-only.

export const API_KEY_SCOPES = ["read", "comment", "full"];

const READ = [
  "GET /api/health",
  "GET /api/projects/:pid/branding",
  "GET /api/projects/:pid/audit",
  "GET /api/projects/:pid/watchers",
  "GET /api/projects/:pid/compliance/:framework",
  "GET /api/projects/:pid/versions/:ref",
  "GET /api/projects/:pid/reports/:ref/versions",
];

// Every entry is a "METHOD /api/pattern" key, matching route.key in
// api.server.js, so a method change cannot silently ride an existing entry.
const COMMENT_WRITE = [
  "POST /api/reports/:ref/comments",
  "POST /api/reports/:ref/comments/:cid/react",
];

// Routes no API key may ever call, whatever its scope. Kept as a separate
// list so the reason is explicit at the point of denial and a scope edit
// cannot accidentally re-open one. Entries are "METHOD /api/pattern" keys.
export const API_KEY_FORBIDDEN = [
  "POST /api/projects/:pid/keys",
  "DELETE /api/keys/:id",
  "POST /api/projects/:pid/invite",
  "POST /api/invites/:id/approve",
  "POST /api/invites/:id/reject",
  "POST /api/invites/:id/decline",
  "DELETE /api/invites/:id",
  "POST /api/invites/accept",
  "POST /api/projects/:pid/join",
  "GET /api/projects/:pid/join",
  "POST /api/projects/:pid/transfer",
  "POST /api/projects/:pid/archive-toggle",
  "DELETE /api/projects/:pid",
  "POST /api/projects/:pid/restore",
  "POST /api/projects/:pid/clone",
  "POST /api/projects/:pid/roles",
  "PATCH /api/projects/:pid/roles/:id",
  "DELETE /api/projects/:pid/roles/:id",
  "PATCH /api/members/:id",
  "DELETE /api/members/:id",
  "PATCH /api/projects/:pid/rules",
  "POST /api/projects/:pid/share-links",
  "GET /api/projects/:pid/share-links",
  "DELETE /api/share-links/:id",
  "POST /api/reports/:ref/share",
  "POST /api/webhooks",
  "DELETE /api/webhooks/:id",
  "POST /api/webhooks/:id/test",
  "GET /api/projects/:pid/webhooks/:id/deliveries",
  "POST /api/projects/:pid/branding",
];

const FULL = [
  ...READ,
  ...COMMENT_WRITE,
  "GET /api/projects/:pid/evidence-zip",
  "POST /api/projects/:pid/assets",
  "PATCH /api/assets/:id",
  "DELETE /api/assets/:id",
  "POST /api/projects/:pid/assets-import",
  "POST /api/projects/:pid/reports",
  "PATCH /api/reports/:ref",
  "DELETE /api/reports/:ref",
  "POST /api/reports/:ref/restore",
  "POST /api/reports/:ref/fix",
  "POST /api/reports/:ref/closure",
  "POST /api/reports/:ref/revalidation",
  "POST /api/reports/:ref/reval-result",
  "POST /api/reports/:ref/approve",
  "POST /api/reports/:ref/reject",
  "POST /api/reports/:ref/side",
  "POST /api/reports/:ref/assign",
  "POST /api/reports/:ref/severity",
  "POST /api/reports/:ref/watch",
  "POST /api/reports/:ref/actions",
  "POST /api/reports/:ref/versions",
  "POST /api/reports/:ref/comments/:cid/edit",
  "DELETE /api/reports/:ref/comments/:cid",
  "POST /api/reports/:ref/files",
  "POST /api/reports/:ref/files/ticket",
  "POST /api/reports/:ref/files/register",
  "GET /api/files/:id",
  "DELETE /api/files/:id",
];

/** The allowed route keys for a scope. Read and comment are pure allowlists. */
export function apiKeyAllowedRoutes(scope) {
  if (scope === "read") return new Set(READ);
  if (scope === "comment") return new Set([...READ, ...COMMENT_WRITE]);
  if (scope === "full") return new Set(FULL);
  return new Set();
}

/**
 * Decide whether an API key of `scope` may call the route `key` (a
 * "METHOD /api/pattern" string). Returns null when allowed, or the message to
 * return with a 403.
 */
export function apiKeyDenial(key, scope) {
  const forbidden = new Set(API_KEY_FORBIDDEN);
  if (forbidden.has(key))
    return "API keys cannot use the credential, member or sharing routes - use a signed-in session";
  if (!apiKeyAllowedRoutes(scope).has(key)) {
    if (["full", "read", "comment"].includes(scope))
      return `This API key (scope: ${scope}) cannot call this route - see the allowed routes in docs/API-KEYS.md`;
    return "This API key has an unknown scope - create a new one in the project";
  }
  return null;
}
