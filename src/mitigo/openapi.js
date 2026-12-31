// OpenAPI 3.1 description of the Mitigo HTTP API, served at
// GET /api/openapi.json. Kept hand-maintained next to the routes in
// api.server.js; the API Center playground renders the paths below with
// the caller's own key/session.

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const ok = (schema) => ({
  description: "OK",
  content: {
    "application/json": {
      schema: schema || { type: "object", properties: { ok: { type: "boolean" } } },
    },
  },
});
const err = { description: "Error", content: { "application/json": { schema: ref("Error") } } };
const op = (path, method, summary, extra = {}) => ({
  [path]: Object.assign({}, extra._merge, {
    [method]: {
      summary,
      tags: [path.split("/")[2] === "public" ? "public" : "api"],
      parameters: (path.match(/:(\w+)/g) || []).map((p) => ({
        name: p.slice(1),
        in: "path",
        required: true,
        schema: { type: "string" },
      })),
      responses: { 200: ok(extra.response), 400: err, 401: err, 403: err, 404: err },
      ...(extra.requestBody
        ? {
            requestBody: {
              required: true,
              content: { "application/json": { schema: extra.requestBody } },
            },
          }
        : {}),
    },
  }),
});

const mergePaths = (...objs) =>
  objs.reduce((acc, o) => {
    for (const [k, v] of Object.entries(o)) acc[k] = { ...(acc[k] || {}), ...v };
    return acc;
  }, {});

export const OPENAPI_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "Mitigo API",
    version: "1.0.0",
    description:
      "Vulnerability tracker API. Authenticate with a session bearer token (browser) or a project API key (mtg_...) scoped to one project. A key reaches only the routes on its scope allowlist: read = the project data reads, comment = read plus the two comment routes, full = the project data routes (reports, lifecycle, comments, assets, files) with the same per-role permission checks. No key can create or revoke keys, invite or admit members, change roles, transfer or archive a project, create share links, register webhooks, rewrite the rules, or call account endpoints.",
  },
  servers: [{ url: "/" }],
  security: [{ bearerAuth: [] }, { apiKeyAuth: [] }],
  tags: [{ name: "api" }, { name: "public" }],
  paths: mergePaths(
    op(
      "/api/state",
      "get",
      "Everything for the signed-in user (projects, reports, comments, rules, keys, webhooks)",
    ),
    op("/api/me", "get", "Current user profile"),
    op("/api/me", "patch", "Update own profile and preferences", {
      requestBody: ref("ProfilePatch"),
    }),
    op("/api/projects", "post", "Create a project", { requestBody: ref("ProjectIn") }),
    op("/api/projects/:pid", "patch", "Update project name/description/org", {
      requestBody: { type: "object" },
    }),
    op("/api/projects/:pid/reports", "post", "Create a report (or draft with draft:true)", {
      requestBody: ref("ReportIn"),
    }),
    op(
      "/api/projects/:pid/reports",
      "get",
      "Reports are read via /api/state or the public summary endpoints",
    ),
    op("/api/reports/:ref", "patch", "Edit report fields", { requestBody: { type: "object" } }),
    op("/api/reports/:ref", "delete", "Move a report to trash (soft delete)"),
    op("/api/reports/:ref/comments", "post", "Add a comment, threaded reply or internal note", {
      requestBody: {
        type: "object",
        properties: {
          text: { type: "string" },
          parentId: { type: "string" },
          kind: { enum: ["comment", "note"] },
        },
        required: ["text"],
      },
    }),
    op("/api/reports/:ref/comments/:cid", "patch", "Edit your own comment"),
    op("/api/reports/:ref/comments/:cid", "delete", "Delete your own comment (or as a manager)"),
    op("/api/reports/:ref/comments/:cid/react", "post", "Toggle an emoji reaction", {
      requestBody: {
        type: "object",
        properties: { emoji: { type: "string", enum: ["👍", "❤️", "👀", "🎉", "✅", "❌", "‼️"] } },
        required: ["emoji"],
      },
    }),
    op("/api/reports/:ref/assign", "post", "Assign to a project member (empty userId unassigns)", {
      requestBody: { type: "object", properties: { userId: { type: "string" } } },
    }),
    op("/api/reports/:ref/severity", "post", "Set severity", {
      requestBody: {
        type: "object",
        properties: { severity: { enum: ["Critical", "High", "Medium", "Low", "Info"] } },
        required: ["severity"],
      },
    }),
    op("/api/reports/:ref/watch", "post", "Watch/unwatch a report", {
      requestBody: { type: "object", properties: { watch: { type: "boolean" } } },
    }),
    op("/api/reports/:ref/fix", "post", "Mark fixed with commit/PR link"),
    op("/api/reports/:ref/closure", "post", "Request closure (approval)"),
    op("/api/reports/:ref/approve", "post", "Approve closure (quorum-aware)"),
    op("/api/reports/:ref/reject", "post", "Reject closure with a reason"),
    op("/api/reports/:ref/revalidation", "post", "Request revalidation with reason + note"),
    op("/api/reports/:ref/reval-result", "post", "Record retest outcome (passed + evidence)"),
    op(
      "/api/reports/:ref/side",
      "post",
      "Side-exit (Risk Accepted/Duplicate/False Positive/custom status)",
    ),
    op("/api/reports/:ref/files", "post", "Attach a file (base64, project size/count limits)"),
    op(
      "/api/reports/:ref/files/ticket",
      "post",
      "Get a signed upload ticket for a large attachment (Supabase Storage or Backblaze B2, whichever driver is active)",
      {
        requestBody: {
          type: "object",
          properties: { name: { type: "string" }, size: { type: "integer" } },
          required: ["name", "size"],
        },
      },
    ),
    op(
      "/api/reports/:ref/files/register",
      "post",
      "Register an uploaded attachment after a direct-to-storage upload (the server verifies the stored size)",
      {
        requestBody: {
          type: "object",
          properties: {
            path: { type: "string" },
            name: { type: "string" },
            mime: { type: "string" },
          },
          required: ["path"],
        },
      },
    ),
    op("/api/reports/:ref/restore", "post", "Restore a trashed report"),
    op("/api/files/:id", "get", "Download a file (attachment, octet-stream)"),
    op("/api/files/:id", "delete", "Delete a file (uploader or manager)"),
    op("/api/projects/:pid/assets", "post", "Create an asset or folder"),
    op("/api/assets/:id", "patch", "Update an asset"),
    op("/api/projects/:pid/keys", "post", "Create an API key (returns the secret once)", {
      requestBody: {
        type: "object",
        properties: {
          name: { type: "string" },
          expiresAt: { type: "string" },
          scopes: { enum: ["full", "read", "comment"] },
          allowedIps: { type: "string" },
        },
        required: ["name"],
      },
    }),
    op("/api/keys/:id", "delete", "Revoke an API key"),
    op("/api/webhooks", "post", "Create a webhook (format + optional HMAC signing secret)", {
      requestBody: {
        type: "object",
        properties: {
          url: { type: "string" },
          projectId: { type: "string" },
          events: { type: "array", items: { type: "string" } },
          format: { enum: ["generic", "slack", "teams", "discord"] },
          signingSecret: { type: "string" },
        },
        required: ["url", "projectId"],
      },
    }),
    op("/api/webhooks/:id", "delete", "Delete a webhook"),
    op("/api/webhooks/:id/test", "post", "Send a test delivery"),
    op("/api/webhooks/:id/deliveries", "get", "Delivery log for a webhook"),
    op("/api/projects/:pid/invite", "post", "Create an invite"),
    op("/api/invites/accept", "post", "Accept an invite token"),
    op("/api/members/:id", "patch", "Change member role/status"),
    op("/api/members/:id", "delete", "Remove a member"),
    op("/api/connectors/cve/:id", "get", "CVE lookup (OSV + CISA KEV + EPSS)"),
    op("/api/connectors/latest", "get", "Latest modified CVEs (NVD feed)"),
    op(
      "/api/connectors/recent",
      "get",
      "Recent vulnerabilities: newly published CVEs (NVD), optional q= keyword and days= window",
    ),
    op("/api/connectors/subdomains", "get", "Passive subdomain discovery (crt.sh)"),
    op("/api/public/health", "get", "Public health probe with per-service uptime"),
    op("/api/public/projects", "get", "Public project summaries (visibility-gated)"),
    op("/api/public/projects/:id", "get", "One public project summary"),
    op("/api/public/stats", "get", "Aggregate counts over visible projects"),
    op("/api/public/cve/:id", "get", "Public CVE lookup"),
    op("/api/public/share/:token", "get", "Shared report/project summary via share link token"),
    op("/api/openapi.json", "get", "This OpenAPI document"),
    op(
      "/api/auth/providers",
      "get",
      "Which sign-in methods the Supabase project has enabled (email, oauth[], passkeys, codeFlow). Public; the login page reads it so it never offers a provider the project rejects.",
    ),
    op(
      "/api/auth/signup-check",
      "post",
      "Per-address signup cap. Called before the browser creates an account: returns allowed=false with the cap message once the deployment's new-account allowance for that client address is used for the day. Returning accounts are always allowed.",
    ),
    op(
      "/api/limits",
      "get",
      "The server-side ceilings in force for the caller: the daily report cap and the signup cap, with how much is used and how much is left in the rolling 24 hour window.",
    ),
  ),
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", description: "Supabase session access token" },
      apiKeyAuth: {
        type: "apiKey",
        in: "header",
        name: "Authorization",
        description: 'Project API key: "Bearer mtg_..." (scoped to one project)',
      },
    },
    schemas: {
      Error: { type: "object", properties: { error: { type: "string" } } },
      ProfilePatch: {
        type: "object",
        properties: {
          name: { type: "string" },
          jobRole: { type: "string" },
          org: { type: "string" },
          tz: { type: "string" },
          skills: { type: "string" },
          theme: { type: "string" },
          onboarded: { type: "boolean" },
          prefs: { type: "object" },
        },
      },
      ProjectIn: {
        type: "object",
        properties: {
          name: { type: "string" },
          description: { type: "string" },
          orgId: { type: "string" },
        },
        required: ["name"],
      },
      ReportIn: {
        type: "object",
        properties: {
          title: { type: "string" },
          severity: { enum: ["Critical", "High", "Medium", "Low", "Info"] },
          impact: { type: "string" },
          steps: { type: "string" },
          poc: { type: "string" },
          remediation: { type: "string" },
          endpoint: { type: "string" },
          cve: { type: "string" },
          cvss: { type: "string" },
          draft: { type: "boolean" },
          assigneeId: { type: "string" },
          assetId: { type: "string" },
          details: {
            type: "object",
            properties: {
              affectedVersions: { type: "string" },
              businessImpact: { type: "string" },
              pocLinks: {
                type: "string",
                description:
                  "Google Drive or OneDrive links (https only, one per line), used instead of uploading a large file",
              },
              custom: { type: "object" },
            },
          },
        },
        required: ["title", "severity"],
      },
    },
  },
};
