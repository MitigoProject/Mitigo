import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

function safeLocalStorage(): Storage | undefined {
  try {
    const storage = localStorage;
    storage.getItem("__mitigo_storage_probe__");
    return storage;
  } catch {
    return undefined;
  }
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

// The public URL can be reachable only from the browser, so server requests go to the runtime URL of the same backend.
function serverSupabaseUrl(publicUrl: string, supabaseKey: string): string | undefined {
  if (typeof window !== "undefined" || typeof process === "undefined") return undefined;
  const serverUrl = process.env["SUPABASE_URL"]?.replace(/\/+$/, "");
  if (
    !serverUrl ||
    serverUrl === publicUrl ||
    process.env["SUPABASE_PUBLISHABLE_KEY"] !== supabaseKey
  )
    return undefined;
  return serverUrl;
}

function createSupabaseFetch(supabaseUrl: string, supabaseKey: string): typeof fetch {
  const publicUrl = supabaseUrl.replace(/\/+$/, "");
  const serverUrl = serverSupabaseUrl(publicUrl, supabaseKey);
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );

    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    }

    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (
      isNewSupabaseApiKey(supabaseKey) &&
      headers.get("Authorization") === `Bearer ${supabaseKey}`
    ) {
      headers.delete("Authorization");
    }

    headers.set("apikey", supabaseKey);
    if (serverUrl) {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(`${publicUrl}/`)) {
        const target = serverUrl + url.slice(publicUrl.length);
        const request =
          typeof input === "string" || input instanceof URL ? target : new Request(target, input);
        return fetch(request, { ...init, headers });
      }
    }
    return fetch(input, { ...init, headers });
  };
}

function createStubClient(): ReturnType<typeof createClient> {
  const notConfigured = () => ({
    message:
      "Supabase is not configured on this deployment. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY at build time (see deployment.md), or continue as guest.",
    status: 503,
  });
  const fail = async () => ({ data: { user: null, session: null }, error: notConfigured() });
  const stubChannel = {
    on() {
      return this;
    },
    subscribe(cb?: (status: string) => void) {
      try {
        cb?.("SUBSCRIBED");
      } catch {
        // A subscriber callback that throws must not break the stub.
      }
      return this;
    },
    unsubscribe: async () => ({ error: null }),
  };
  const queryStub = (): unknown => {
    const s: Record<string, unknown> = {
      select: () => s,
      eq: () => s,
      neq: () => s,
      in: () => s,
      order: () => s,
      limit: () => s,
      range: () => s,
      single: async () => ({ data: null, error: notConfigured() }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: (v: unknown) => void) =>
        Promise.resolve({ data: null, error: notConfigured() }).then(resolve),
    };
    return s;
  };
  const stub = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: notConfigured() }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => ({ error: null }),
      signInWithPassword: fail,
      signUp: fail,
      signInWithOAuth: fail,
      signInWithOtp: fail,
      verifyOtp: fail,
      exchangeCodeForSession: fail,
      resetPasswordForEmail: fail,
      resend: fail,
      updateUser: fail,
    },
    channel: () => stubChannel,
    removeChannel: async () => {},
    from: () => queryStub(),
    storage: {
      from: () => ({
        uploadToSignedUrl: async () => ({ data: null, error: notConfigured() }),
        createSignedUrl: async () => ({ data: null, error: notConfigured() }),
      }),
    },
  };
  return stub as unknown as ReturnType<typeof createClient>;
}

function createSupabaseClient() {
  // Use import.meta.env for client-side (Vite build-time replacement)
  // Fall back to process.env for SSR (server-side rendering)
  const SUPABASE_URL = import.meta.env["VITE_SUPABASE_URL"] || process.env["SUPABASE_URL"];
  const SUPABASE_PUBLISHABLE_KEY =
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] || process.env["SUPABASE_PUBLISHABLE_KEY"];

  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    // No Supabase configured (e.g. guest-mode UAT/demo build): never throw,
    // or the whole app dies at boot before guest mode can start. The stub
    // resolves "no session" so boot falls through to guest mode, and auth
    // actions return a clear "not configured" error.
    console.warn(
      "[Supabase] Not configured (missing VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY) - stub client active; guest mode works, sign-in disabled.",
    );
    return createStubClient();
  }

  const client = createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: {
      fetch: createSupabaseFetch(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY),
    },
    auth: {
      storage: typeof window === "undefined" ? undefined : safeLocalStorage(),
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  return client;
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

// Import the supabase client like this:
// import { supabase } from "@/integrations/supabase/client";
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
