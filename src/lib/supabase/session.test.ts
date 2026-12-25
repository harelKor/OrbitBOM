import { NextRequest } from "next/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The real @supabase/ssr and auth-js, with only the network replaced: what matters here is how that
// library behaves when Supabase doesn't answer (OPS2-6).
// A project of its own per test: auth-js keeps each project's keys for the life of the process.
let project = 0;
const PROJECT = () => `https://project${project}.supabase.co`;
const KEYS = () => `${PROJECT()}/auth/v1/.well-known/jwks.json`;

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
type Key = { kid: string; sign: (exp: number) => Promise<string>; jwk: object };
async function makeKey(kid: string): Promise<Key> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    kid,
    jwk: { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid, alg: "ES256" },
    async sign(exp) {
      const head = `${b64({ alg: "ES256", typ: "JWT", kid })}.${b64({ sub: "u1", email: "member@orbit.test", exp, iat: exp - 3600 })}`;
      const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(head));
      return `${head}.${Buffer.from(sig).toString("base64url")}`;
    },
  };
}
const now = () => Math.floor(Date.now() / 1000);
const cookie = (token: string, exp: number) => `sb-project${project}-auth-token=base64-${b64({ access_token: token, refresh_token: "r1", token_type: "bearer", expires_in: 3600, expires_at: exp, user: { id: "u1" } })}`;

let keys: object[];
// How Supabase behaves in a test: null = answers, a number = that status for everything, "off" = no answer.
let outage: number | "off" | null;
let refresh: () => Response;
const asked: string[] = [];
const net = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  asked.push(url);
  if (outage === "off") throw new TypeError("fetch failed");
  if (outage) return new Response("<html>unavailable</html>", { status: outage });
  if (url === KEYS()) return Response.json({ keys });
  if (url.includes("grant_type=refresh_token")) return refresh();
  return Response.json({ code: "bad_jwt", message: "invalid" }, { status: 403 });
});

let good: Key;
let other: Key;
beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "public";
  good = await makeKey("k1");
  other = await makeKey("k1");
});
beforeEach(() => {
  project++;
  process.env.NEXT_PUBLIC_SUPABASE_URL = PROJECT();
  vi.resetModules();
  delete (globalThis as { orbitSignInKeys?: unknown }).orbitSignInKeys;
  vi.stubGlobal("fetch", net);
  keys = [good.jwk];
  outage = null;
  refresh = () => Response.json({ code: "refresh_token_not_found", message: "gone" }, { status: 400 });
  asked.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function visit(path: string, session?: string) {
  const { updateSession } = await import("./proxy");
  return updateSession(new NextRequest(`https://orbit.test${path}`, { headers: session ? { cookie: session } : {} }));
}
const live = async (key = good) => cookie(await key.sign(now() + 3000), now() + 3000);
const expired = async (key = good) => cookie(await key.sign(now() - 60), now() - 60);
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";

describe("a session while Supabase is down", () => {
  it("still counts after the keys' 10 minutes, on the last keys Supabase gave", async () => {
    expect(passed(await visit("/robots", await live()))).toBe(true);
    outage = "off";
    // auth-js forgets the keys after 10 minutes and asks again.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60_000 });
    const before = asked.length;
    expect(passed(await visit("/robots", await live()))).toBe(true);
    expect(asked.slice(before)).toContain(KEYS());
    // A paused project answers, with a status auth-js doesn't know as an outage.
    outage = 540;
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect(passed(await visit("/robots", await live()))).toBe(true);
  });

  it("never lets in a session signed by someone else, or an expired one", async () => {
    await visit("/robots", await live());
    outage = "off";
    const forged = await visit("/robots", await live(other));
    expect(passed(forged)).toBe(false);
    expect(forged.headers.get("location")).toContain("/login");
    const { checkSession } = await import("./session");
    const { createClient } = await import("@supabase/supabase-js");
    const auth = createClient(PROJECT(), "public", { auth: { persistSession: false } }).auth;
    const token = await good.sign(now() - 60);
    expect(await checkSession({ getClaims: () => auth.getClaims(token) })).toEqual({ state: "out" });
  });

  it.each([["off" as const], [503], [540], [402], [429]])("answers 503, not /login, when an expired session can't be renewed (%s)", async (how) => {
    outage = how;
    const { checkSession } = await import("./session");
    // The same check with a short wait: auth-js retries for 30 s.
    const { createServerClient } = await import("@supabase/ssr");
    const { supabaseFetch } = await import("./session");
    const set = vi.fn();
    const session = await expired();
    const at = session.indexOf("=");
    const [name, value] = [session.slice(0, at), session.slice(at + 1)];
    const client = createServerClient(PROJECT(), "public", { global: { fetch: supabaseFetch }, cookies: { getAll: () => [{ name, value }], setAll: set } });
    expect(await checkSession(client.auth, 300)).toEqual({ state: "down" });
    // The cookie is left alone, so the session is renewed once Supabase is back.
    expect(set).not.toHaveBeenCalled();
  });

  it("says so on a page, in JSON to the app's own calls, and leaves the paths that don't need it", async () => {
    outage = "off";
    // No keys yet (just restarted): a good session can't be checked either.
    const session = await live();
    const page = await visit("/robots/r1", session);
    expect(page.status).toBe(503);
    expect(page.headers.get("set-cookie")).toBeNull();
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toContain("Sign-in is down");
    const api = await visit("/api/places", session);
    expect(api.status).toBe(503);
    expect(await api.json()).toEqual({ error: "Sign-in is down. Try again in a few minutes." });
    expect((await visit("/login", session)).status).toBe(503);
    for (const path of ["/onshape/panel", "/api/panel/logout", "/api/ready", "/auth/signout"]) expect(passed(await visit(path, session))).toBe(true);
    // Someone with no session at all is simply signed out.
    expect((await visit("/robots/r1")).headers.get("location")).toContain("/login");
    expect(passed(await visit("/login"))).toBe(true);
  }, 30_000);
});

describe("a session while Supabase answers", () => {
  it("is over when Supabase refuses to renew it", async () => {
    const res = await visit("/robots", await expired());
    expect(res.headers.get("location")).toContain("/login");
  });

  it("stops counting when its key is withdrawn", async () => {
    const session = await live();
    expect(passed(await visit("/robots", session))).toBe(true);
    keys = [{ ...good.jwk, kid: "k2" }];
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 11 * 60_000 });
    expect((await visit("/robots", session)).headers.get("location")).toContain("/login");
  });
});

it("knows the session's cookies", async () => {
  const { isSessionCookie } = await import("./session");
  expect(["sb-project-auth-token", "sb-project-auth-token.0", "sb-project-auth-token.12"].every(isSessionCookie)).toBe(true);
  expect(["orbit_panel_session", "sb-project-auth-token-code-verifier", "theme"].some(isSessionCookie)).toBe(false);
});
