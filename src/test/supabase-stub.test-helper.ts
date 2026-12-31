// A tiny in-memory stand-in for the Supabase admin client, enough to drive the
// real handlers in api.server.js during tests. It implements the query builder
// surface the server uses (select/eq/in/is/neq/lt/limit/order/single/
// maybeSingle, insert, upsert, update, delete) over plain arrays.

type Row = Record<string, any>;

const eq = (a: any, b: any) => String(a ?? "") === String(b ?? "");

function matches(row: Row, filters: Array<(r: Row) => boolean>) {
  return filters.every((f) => f(row));
}

class Query implements PromiseLike<{ data: any; error: null }> {
  private filters: Array<(r: Row) => boolean> = [];
  private op: "select" | "insert" | "upsert" | "update" | "delete" = "select";
  private singleRow = false;
  private maybe = false;
  private limitN: number | null = null;
  private rangeFrom = 0;
  private orderBy: { col: string; asc: boolean } | null = null;
  private payload: any = null;
  private returning: string | null = null;
  private conflictKey: string | null = null;

  constructor(
    private db: Record<string, Row[]>,
    private table: string,
  ) {}

  private rows(): Row[] {
    return (this.db[this.table] ||= []);
  }

  select(cols = "*") {
    if (this.op !== "select") {
      this.returning = cols;
      return this;
    }
    return this;
  }
  eq(col: string, val: any) {
    // Postgres rows read back without an explicit column default arrive as
    // null; the server inserts "status" only for explicit statuses, so treat
    // a null status as "active" the way the schema default would.
    if (col === "status") this.filters.push((r) => eq(r.status ?? "active", val));
    else this.filters.push((r) => eq(r[col], val));
    return this;
  }
  neq(col: string, val: any) {
    this.filters.push((r) => !eq(r[col], val));
    return this;
  }
  in(col: string, vals: any[]) {
    // PostgREST answers `in.(...)` with an empty list with zero rows; a stub that
    // ignored the list would let the server read every row of the table.
    const set = new Set((vals || []).map(String));
    this.filters.push((r) => set.size > 0 && set.has(String(r[col] ?? "")));
    return this;
  }
  is(col: string, val: any) {
    this.filters.push((r) =>
      val === null ? r[col] === null || r[col] === undefined : r[col] === val,
    );
    return this;
  }
  lt(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? "") < String(val));
    return this;
  }
  gte(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? "") >= String(val));
    return this;
  }
  lte(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? "") <= String(val));
    return this;
  }
  /**
   * PostgREST `or=(a.eq.x,b.eq.y)` filter: any one group may match. Supports
   * the `col.eq.value` form the server uses for report-ref lookups.
   */
  or(expr: string) {
    const groups = String(expr)
      .split(",")
      .map((g) => g.trim())
      .filter(Boolean)
      .map((g) => {
        const m = g.match(/^([A-Za-z0-9_]+)\.(eq|neq)\.(.*)$/);
        if (!m) return () => false;
        const [, col, op, val] = m;
        return op === "eq" ? (r: Row) => eq(r[col], val) : (r: Row) => !eq(r[col], val);
      });
    if (groups.length) this.filters.push((r) => groups.some((g) => g(r)));
    return this;
  }
  gt(col: string, val: any) {
    this.filters.push((r) => String(r[col] ?? "") > String(val));
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  order(col: string, opts?: { ascending?: boolean }) {
    this.orderBy = { col, asc: opts?.ascending !== false };
    return this;
  }
  range(from: number, to: number) {
    // PostgREST-style: an inclusive window slice, not "first N rows".
    this.rangeFrom = from;
    this.limitN = Math.max(0, to - from + 1);
    return this;
  }
  single() {
    this.singleRow = true;
    return this;
  }
  maybeSingle() {
    this.maybe = true;
    return this;
  }
  insert(v: any) {
    this.op = "insert";
    this.payload = Array.isArray(v) ? v : [v];
    return this;
  }
  upsert(v: any, opts?: { onConflict?: string }) {
    this.op = "upsert";
    this.payload = Array.isArray(v) ? v : [v];
    this.conflictKey = opts?.onConflict || null;
    return this;
  }
  update(v: any) {
    this.op = "update";
    this.payload = v;
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }

  /** Column defaults from supabase/schema.sql, applied when a column is absent. */
  private withDefaults(r: Row): Row {
    const out: Row = { ...r };
    const now = new Date().toISOString();
    if (this.table === "invites") out.status ??= "pending";
    if (this.table === "members") {
      out.status ??= "active";
      out.custom_role ??= "";
      out.invited_at ??= now;
    }
    if (this.table === "rules") out.data ??= {};
    if (this.table === "projects") {
      out.description ??= "";
      out.prefix ??= "MTG";
      out.created_at ??= now;
    }
    return out;
  }

  private run(): Row[] {
    const rows = this.rows();
    if (this.op === "insert") {
      for (const r of this.payload) rows.push(this.withDefaults(r));
      return this.payload.map((r: Row) => this.withDefaults(r));
    }
    if (this.op === "upsert") {
      const out: Row[] = [];
      for (const r0 of this.payload) {
        const r = this.withDefaults(r0);
        const keyCols = this.conflictKey
          ? this.conflictKey.split(",").map((s) => s.trim())
          : ["id"];
        const hit = rows.find((x) => keyCols.every((c) => eq(x[c], r[c])));
        if (hit) Object.assign(hit, r);
        else rows.push({ ...r });
        out.push({ ...r });
      }
      return out;
    }
    if (this.op === "update") {
      const hit = rows.filter((r) => matches(r, this.filters));
      for (const r of hit) Object.assign(r, this.payload);
      return hit;
    }
    if (this.op === "delete") {
      const hit = rows.filter((r) => matches(r, this.filters));
      this.db[this.table] = rows.filter((r) => !hit.includes(r));
      return hit;
    }
    let out = rows.filter((r) => matches(r, this.filters));
    if (this.orderBy) {
      const { col, asc } = this.orderBy;
      out = out.slice().sort((a, b) => {
        const av = String(a[col] ?? "");
        const bv = String(b[col] ?? "");
        return asc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    if (this.limitN !== null) out = out.slice(this.rangeFrom, this.rangeFrom + this.limitN);
    return out;
  }

  then<TResult1 = { data: any; error: null }, TResult2 = never>(
    onfulfilled?: ((v: { data: any; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((r: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    let data: any = this.run();
    if (this.singleRow || this.maybe) {
      data = data[0] ?? null;
      if (this.singleRow && data === null) {
        return Promise.resolve({ data: null, error: { message: "no rows" } } as any).then(
          onfulfilled as any,
          onrejected as any,
        );
      }
    }
    return Promise.resolve({ data, error: null }).then(onfulfilled as any, onrejected as any);
  }
}

export function makeSupabaseStub(seed: Record<string, Row[]> = {}) {
  const db: Record<string, Row[]> = {};
  for (const [k, v] of Object.entries(seed)) db[k] = v.map((r) => ({ ...r }));

  // token -> user. A token can be given an expiry or revoked so tests can
  // exercise "the session is no longer valid" the way Supabase Auth reports it
  // (getUser returns an error and no user).
  const users = new Map<
    string,
    { id: string; email: string; user_metadata?: any; expiresAt?: number }
  >();
  const revoked = new Set<string>();

  // Objects that the code under test PUTs into Storage. Keyed by bucket/path.
  const objects = new Map<string, { size: number; contentType: string }>();

  const client = {
    from: (table: string) => new Query(db, table),
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => ({
          data: {
            path,
            token: `up-${bucket}-${path}`,
            signedUrl: `https://storage.test/${bucket}/${path}`,
          },
          error: null,
        }),
        createSignedUrl: async (path: string) => ({
          data: { signedUrl: `https://storage.test/signed/${bucket}/${path}` },
          error: null,
        }),
        list: async (folder: string, opts?: { search?: string }) => ({
          data: [...objects.entries()]
            .filter(([k]) => k.startsWith(`${bucket}/${folder}/`))
            .map(([k, v]) => ({
              name: k.slice(k.lastIndexOf("/") + 1),
              metadata: { size: v.size, mimetype: v.contentType },
            }))
            .filter((x) => !opts?.search || x.name === opts.search),
          error: null,
        }),
        remove: async (paths: string | string[]) => {
          for (const p of Array.isArray(paths) ? paths : [paths]) objects.delete(`${bucket}/${p}`);
          return { data: null, error: null };
        },
      }),
    },
    auth: {
      getUser: async (token: string) => {
        const u = users.get(token);
        if (!u) return { data: { user: null }, error: { message: "invalid token" } };
        const expired = typeof u.expiresAt === "number" && u.expiresAt < Date.now();
        if (expired || revoked.has(token)) {
          return { data: { user: null }, error: { message: "token expired or revoked" } };
        }
        return { data: { user: u }, error: null };
      },
      admin: {
        signOut: async (token?: string, scope?: string) => {
          // Mirror Supabase "sign out everywhere" (scope 'global'): every one of
          // that user's tokens stops resolving, not just the current one.
          if (token && users.has(token)) {
            if (scope === "global") {
              const uid = users.get(token)!.id;
              for (const [t, u] of users) if (u.id === uid) revoked.add(t);
            } else {
              revoked.add(token);
            }
          }
          return { error: null };
        },
      },
    },
  };

  return {
    client,
    db,
    objects,
    putObject(
      bucket: string,
      path: string,
      size: number,
      contentType = "application/octet-stream",
    ) {
      objects.set(`${bucket}/${path}`, { size, contentType });
    },
    addUser(id: string, email: string, meta: any = {}) {
      revoked.delete(`token-${id}`);
      users.set(`token-${id}`, { id, email, user_metadata: meta });
      return `token-${id}`;
    },
    /** Register a token bound to an existing user, with an expiry/revoked state. */
    addToken(token: string, id: string, email: string, meta: any = {}) {
      revoked.delete(token);
      users.set(token, { id, email, user_metadata: meta });
      return token;
    },
    expireToken(token: string, at: number) {
      const u = users.get(token);
      if (u) u.expiresAt = at;
    },
    revokeToken(token: string) {
      revoked.add(token);
    },
    all(table: string) {
      return db[table] || [];
    },
  };
}
