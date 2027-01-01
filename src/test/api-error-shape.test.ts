// The 500 path: the server logs method, path, a request id and the error's own
// code/message (never the body or a token), and echoes the id so a user can
// quote it. The user-facing message stays plain.
import { describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const ROOT = process.cwd();

describe("server error helper", () => {
  it("logs an id, the route and the error, but never the body", async () => {
    const src = await readFile(resolve(ROOT, "src/mitigo/api.server.js"), "utf8");
    expect(src).toContain("const logServerError = (request, e, requestId)");
    expect(src).toContain("const requestIdOf = (request)");
    // the log line carries the id, method, path, code and message
    const line = src.slice(src.indexOf("const logServerError"));
    expect(line).toContain("api error id=");
    expect(line).toContain("request.method");
    expect(line).toContain("pathOf(request)");
    expect(line).toContain("e?.message");
    // and it is not logging the request body or an authorization header
    const body = line.slice(0, line.indexOf("const pathOf"));
    expect(body).not.toContain("body");
    expect(body).not.toContain("authorization");
    expect(body).not.toContain('headers.get("authorization');
  });

  it("answers a 500 with a requestId and an X-Request-Id header", async () => {
    const src = await readFile(resolve(ROOT, "src/mitigo/api.server.js"), "utf8");
    expect(src).toContain(
      '{ error: "Server error - please try again", requestId, retryable: true }',
    );
    expect(src).toContain('res.headers.set("X-Request-Id", requestId)');
    // the raw error message never reaches the browser on a 500
    expect(src).not.toContain("json({ error: e.message }, 500)");
  });
});
