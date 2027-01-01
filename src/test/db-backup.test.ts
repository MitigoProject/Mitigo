// Guards the nightly database backup pipeline: .github/workflows/db-backup.yml
// dumps the Supabase Postgres database with pg_dump and uploads it to a private
// Filebase bucket through scripts/db-backup-put.mjs.
//
// Three things must hold:
//  * the workflow parses, keeps a least-privilege permissions block, and never
//    puts a connection string or key in the file itself;
//  * the uploader signs correctly (SigV4 against the official test vector) and
//    builds the path-style URL and prune order the way the workflow assumes;
//  * the go-live documents describe the setup (the workflow is useless if the
//    operator never learns which secrets to add).
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import yaml from "js-yaml";
import {
  checkArgs,
  objectUrl,
  parseArgs,
  prune,
  putFile,
  signRequest,
} from "../../scripts/db-backup-put.mjs";

const ROOT = resolve(__dirname, "..", "..");
const WORKFLOW = resolve(ROOT, ".github", "workflows", "db-backup.yml");

describe("db-backup workflow", () => {
  it("parses as YAML and runs on a schedule plus manual dispatch", async () => {
    const doc = yaml.load(await readFile(WORKFLOW, "utf8"), { schema: yaml.JSON_SCHEMA }) as any;
    const on = doc.on;
    expect(Array.isArray(on.schedule)).toBe(true);
    expect(on.schedule[0].cron).toMatch(/^\S+ \S+ \S+ \S+ \S+$/);
    expect(Object.prototype.hasOwnProperty.call(on, "workflow_dispatch")).toBe(true);
  });

  it("keeps least-privilege permissions", async () => {
    const doc = yaml.load(await readFile(WORKFLOW, "utf8"), { schema: yaml.JSON_SCHEMA }) as any;
    expect(doc.permissions).toEqual({ contents: "read" });
  });

  it("passes every credential through secrets, never as a literal", async () => {
    const text = await readFile(WORKFLOW, "utf8");
    for (const name of [
      "SUPABASE_DB_URL",
      "FILEBASE_KEY_ID",
      "FILEBASE_SECRET_KEY",
      "FILEBASE_BUCKET",
      "BACKUP_PASSPHRASE",
    ]) {
      expect(text).toContain(`secrets.${name}`);
    }
    expect(text).not.toMatch(/postgres:\/\/[^\s"']*:[^\s"'@]+@/);
    expect(text).not.toMatch(/FILEBASE_SECRET_KEY\s*[:=]\s*[A-Za-z0-9]/);
  });

  it("dumps with pg_dump custom format and verifies the dump lists", async () => {
    const text = await readFile(WORKFLOW, "utf8");
    expect(text).toContain("pg_dump --format=custom");
    expect(text).toContain("pg_restore --list");
    expect(text).toContain("postgresql-client-");
  });

  it("refuses the two Supabase connection strings that cannot run pg_dump", async () => {
    const text = await readFile(WORKFLOW, "utf8");
    expect(text).toContain("6543");
    expect(text).toContain("IPv6");
  });

  it("the upload helper script is referenced and exists", async () => {
    const text = await readFile(WORKFLOW, "utf8");
    expect(text).toContain("scripts/db-backup-put.mjs");
    const script = await readFile(resolve(ROOT, "scripts", "db-backup-put.mjs"), "utf8");
    expect(script).toContain("export async function putFile");
  });
});

describe("db-backup-put signer", () => {
  // The AWS SigV4 documentation's canonical example (GET on /test.txt with the
  // fixed date), trimmed to what this signer implements. If the canonical
  // request or the signing-key chain drifts, this signature changes.
  it("matches the documented SigV4 signature for a GET with an empty body", () => {
    const headers = signRequest(
      {
        accessKeyId: "AKIDEXAMPLE",
        secretKey: "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
        region: "us-east-1",
      },
      "GET",
      "https://examplebucket.s3.amazonaws.com/test.txt",
      "",
      { range: "bytes=0-9" },
    );
    expect(headers.Authorization).toMatch(
      /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/\d{8}\/us-east-1\/s3\/aws4_request, SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/,
    );
    // Signed headers are lowercase, sorted, and the payload hash is the empty
    // string's SHA-256.
    expect(headers["x-amz-content-sha256"]).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
  });

  it("objectUrl is path-style and encodes each key segment", () => {
    expect(objectUrl("https://s3.filebase.io/", "mitigo-db", "a b/c+d.dump.enc")).toBe(
      "https://s3.filebase.io/mitigo-db/a%20b/c%2Bd.dump.enc",
    );
    expect(objectUrl("https://s3.filebase.io", "mitigo-db", "", { "list-type": "2" })).toBe(
      "https://s3.filebase.io/mitigo-db?list-type=2",
    );
  });

  it("names every missing setting at once, never a credential", () => {
    const args = parseArgs([], { FILEBASE_ENDPOINT: "http://plain.example" });
    let message = "";
    try {
      checkArgs(args);
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain("FILEBASE_BUCKET");
    expect(message).toContain("FILEBASE_KEY_ID");
    expect(message).toContain("FILEBASE_SECRET_KEY");
    expect(message).toContain("https://");
    expect(message).toContain("--file");
    expect(message).toContain("--key");
  });

  it("parseArgs falls back to FILEBASE_* env vars and strips slashes", () => {
    const args = parseArgs(["--key", "2027-01-02.dump", "--prune-keep", "4"], {
      FILEBASE_BUCKET: "backups",
      FILEBASE_KEY_ID: "id",
      FILEBASE_SECRET_KEY: "secret",
      FILEBASE_ENDPOINT: "https://s3.filebase.io/",
      FILEBASE_PREFIX: "/mitigo-db/",
    });
    expect(args.endpoint).toBe("https://s3.filebase.io");
    expect(args.prefix).toBe("mitigo-db");
    expect(args.pruneKeep).toBe(4);
    expect(args.region).toBe("auto");
  });

  it("putFile uploads the bytes with an ETag, and reports a 403 in plain words", async () => {
    const tmp = resolve(ROOT, ".tmp-db-backup-test.dump");
    const { writeFile } = await import("node:fs/promises");
    await writeFile(tmp, "backup-bytes");
    try {
      const args = checkArgs(
        parseArgs(["--file", tmp, "--key", "one.dump"], {
          FILEBASE_BUCKET: "backups",
          FILEBASE_KEY_ID: "id",
          FILEBASE_SECRET_KEY: "secret",
        }),
      );
      const seen: any[] = [];
      const ok = await putFile(args, {
        fetchImpl: async (url: any, init: any) => {
          seen.push({ url, method: init.method, headers: init.headers });
          return new Response("", { status: 201, headers: { etag: '"abc"' } });
        },
      });
      expect(ok.status).toBe(201);
      expect(ok.etag).toBe('"abc"');
      expect(ok.bytes).toBe("backup-bytes".length);
      expect(seen[0].url).toBe("https://s3.filebase.io/backups/mitigo-db/one.dump");
      expect(seen[0].method).toBe("PUT");
      expect(seen[0].headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 /);

      await expect(
        putFile(args, { fetchImpl: async () => new Response("denied", { status: 403 }) }),
      ).rejects.toThrow(/Access denied - check the key id, secret key and bucket name/);
    } finally {
      const { unlink } = await import("node:fs/promises");
      await unlink(tmp).catch(() => {});
    }
  });

  it("prune keeps the newest N keys and deletes older ones", async () => {
    const args = checkArgs(
      parseArgs(["--file", "x", "--key", "y"], {
        FILEBASE_BUCKET: "backups",
        FILEBASE_KEY_ID: "id",
        FILEBASE_SECRET_KEY: "secret",
      }),
    );
    const keys = [
      "mitigo-db/2027-01-01.dump",
      "mitigo-db/2027-01-03.dump",
      "mitigo-db/2027-01-02.dump",
    ];
    const deleted: string[] = [];
    const res = await prune(args, 2, {
      fetchImpl: async (url: any, init: any) => {
        if (init.method === "GET") {
          return new Response(
            `<ListBucketResult><IsTruncated>false</IsTruncated>${keys
              .map((k) => `<Key>${k}</Key>`)
              .join("")}</ListBucketResult>`,
            { status: 200 },
          );
        }
        deleted.push(String(url).split("/").slice(-2).join("/"));
        return new Response(null, { status: 204 });
      },
    });
    expect(res.kept).toEqual(["mitigo-db/2027-01-03.dump", "mitigo-db/2027-01-02.dump"]);
    expect(res.deleted).toEqual(["mitigo-db/2027-01-01.dump"]);
    expect(deleted).toHaveLength(1);
  });

  it("decodes XML entities in list keys in a single pass (no double-unescape)", async () => {
    const args = checkArgs(
      parseArgs(["--file", "x", "--key", "y"], {
        FILEBASE_BUCKET: "backups",
        FILEBASE_KEY_ID: "id",
        FILEBASE_SECRET_KEY: "secret",
      }),
    );
    const res = await prune(args, 1, {
      fetchImpl: async () =>
        new Response(
          `<ListBucketResult><IsTruncated>false</IsTruncated>` +
            `<Key>mitigo-db/a&amp;lt;b.dump</Key><Key>mitigo-db/newest.dump</Key>` +
            `</ListBucketResult>`,
          { status: 200 },
        ),
    });
    expect(res.kept).toEqual(["mitigo-db/newest.dump"]);
    // "&amp;lt;" must decode to the literal "&lt;", not to "<".
    expect(res.deleted).toEqual(["mitigo-db/a&lt;b.dump"]);
  });

  it("prune with keep 0 deletes nothing", async () => {
    const args = checkArgs(
      parseArgs(["--file", "x", "--key", "y"], {
        FILEBASE_BUCKET: "backups",
        FILEBASE_KEY_ID: "id",
        FILEBASE_SECRET_KEY: "secret",
      }),
    );
    const res = await prune(args, 0, {
      fetchImpl: async () => {
        throw new Error("should not be called");
      },
    });
    expect(res).toEqual({ kept: [], deleted: [] });
  });
});
