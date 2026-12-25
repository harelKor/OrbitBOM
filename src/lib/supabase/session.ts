import type { SupabaseClient } from "@supabase/supabase-js";

// Supabase only signs people in, so it being down must not close the site to people who are signed
// in already (audit 2026-12-24, OPS2-6). Two things used to do that: its public keys are asked for
// again every 10 minutes, and a check that failed looked the same as "signed out".

// How long one check may wait for Supabase. auth-js itself retries for 30 s, and the service worker
// shows a page's saved copy after 8 s.
const WAIT_MS = 6000;

const KEYS_PATH = "/.well-known/jwks.json";
// On globalThis: the proxy and the pages are separate bundles in the same server.
const store = globalThis as unknown as { orbitSignInKeys?: Map<string, string> };
const kept = (store.orbitSignInKeys ??= new Map());

const hasKeys = (body: string) => {
  try {
    return !!(JSON.parse(body) as { keys?: unknown[] }).keys?.length;
  } catch {
    return false;
  }
};

// The fetch our Supabase clients use.
// - The last public keys it answered with stand in while it doesn't answer. Asked first every time,
//   so a key Supabase has withdrawn stops counting as soon as it can say so. Keys only prove who
//   signed a session: its own expiry is still checked, so nobody stays in longer than the hour (at
//   most) their session had left.
// - auth-js deletes the session on any answer it doesn't know as an outage. A paused project (540),
//   a spent allowance (402) and "too many requests" (429) say nothing about the member, so they are
//   handed on as a plain 503, which it does know.
export async function supabaseFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  const wantsKeys = url.split("?")[0].endsWith(KEYS_PATH);
  // Signing in itself may take longer than a check.
  const timeout = AbortSignal.timeout(wantsKeys ? WAIT_MS / 2 : url.includes("grant_type=refresh_token") ? WAIT_MS : 20_000);
  const signal = init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  const res = await fetch(input, { ...init, signal }).catch((err: unknown) => {
    if (wantsKeys && kept.has(url)) return null;
    throw err;
  });
  if (wantsKeys) {
    const body = res?.ok ? await res.text().catch(() => "") : "";
    if (hasKeys(body)) kept.set(url, body);
    else if (!res?.ok && kept.has(url)) return Response.json(JSON.parse(kept.get(url)!));
    if (res?.ok) return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
  }
  if (!res || res.status === 402 || res.status === 408 || res.status === 429 || res.status >= 500) return Response.json({ message: `Supabase answered ${res?.status}` }, { status: 503 });
  return res;
}

// The cookies @supabase/ssr keeps the session in: sb-<project>-auth-token, split into .0, .1… when long.
export const isSessionCookie = (name: string) => /^sb-.+-auth-token(\.\d+)?$/.test(name);

type Auth = SupabaseClient["auth"];
type Claims = NonNullable<Awaited<ReturnType<Auth["getClaims"]>>["data"]>["claims"];

// Who the session cookie says this is. "out" only when that is certain: no session, or Supabase
// refused it. "down" when Supabase was needed (to renew the session, or for its keys) and didn't
// answer: neither let in nor signed out.
export type SessionCheck = { state: "in"; claims: Claims } | { state: "out" } | { state: "down" };

// The errors that mean Supabase or the session itself said no; any other is "couldn't check".
const REFUSED = new Set(["AuthSessionMissingError", "AuthInvalidJwtError"]);
const refused = (err: { name: string; status?: number }) => REFUSED.has(err.name) || (err.name === "AuthApiError" && !!err.status && err.status < 500);

export async function checkSession(auth: Pick<Auth, "getClaims">, waitMs = WAIT_MS): Promise<SessionCheck> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((r) => (timer = setTimeout(() => r("late"), waitMs)));
  try {
    const answer = await Promise.race([auth.getClaims(), late]);
    if (answer === "late") return { state: "down" };
    if (answer.data?.claims) return { state: "in", claims: answer.data.claims };
    return !answer.error || refused(answer.error) ? { state: "out" } : { state: "down" };
  } finally {
    clearTimeout(timer);
  }
}

// Thrown where a page or action needs to know who is asking and that couldn't be checked.
export class SignInDownError extends Error {
  constructor() {
    super("Sign-in is down. Try again in a few minutes.");
    this.name = "SignInDownError";
  }
}
