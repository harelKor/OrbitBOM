import { readFileSync } from "node:fs";
import vm from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

// public/sw.js itself, run against a small stand-in for the browser: when a device's saved pages and
// notifications go (OPS2-6, and the shared shop phones).
type Answer = { status: number; type?: string; body?: string } | null;
const source = readFileSync("public/sw.js", "utf8");
const ORIGIN = "https://orbit.test";

let cached: Map<string, Map<string, Response>>;
let unsubscribe: ReturnType<typeof vi.fn>;
let answer: Answer;
let go: (path: string, method?: string) => Promise<Response | undefined>;

const urlOf = (r: unknown) => (typeof r === "string" ? r : (r as { url: string }).url);

beforeEach(() => {
  cached = new Map();
  unsubscribe = vi.fn(async () => true);
  answer = { status: 200 };
  const open = async (name: string) => {
    if (!cached.has(name)) cached.set(name, new Map());
    const c = cached.get(name)!;
    return {
      match: async (r: unknown) => c.get(urlOf(r))?.clone(),
      put: async (r: unknown, res: Response) => void c.set(urlOf(r), res),
      keys: async () => [...c.keys()].map((url) => ({ url })),
      delete: async (r: unknown) => c.delete(urlOf(r)),
    };
  };
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    registration: { pushManager: { getSubscription: async () => ({ unsubscribe }) } },
  };
  const fetchPage = async () => {
    if (!answer) throw new TypeError("offline");
    const res = answer.type === "opaqueredirect" ? new Response(null) : new Response(answer.body ?? "<html></html>", { status: answer.status, headers: { "content-type": "text/html" } });
    Object.defineProperty(res, "type", { value: answer.type ?? "basic" });
    if (answer.type === "opaqueredirect") Object.defineProperties(res, { ok: { value: false }, status: { value: 0 } });
    return res;
  };
  vm.runInNewContext(source, { self, caches: { open, delete: async (n: string) => cached.delete(n), keys: async () => [...cached.keys()] }, fetch: fetchPage, URL, Response, Headers, Request, Promise, setTimeout, Date, Map, Set, Number, String });
  go = async (path, method = "GET") => {
    const waits: Promise<unknown>[] = [];
    let response: Promise<Response> | undefined;
    handlers.fetch({
      request: { method, mode: "navigate", url: ORIGIN + path },
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      respondWith: (p: Promise<Response>) => (response = p),
    });
    const out = await response;
    await Promise.all(waits);
    return out;
  };
});

const pages = () => cached.get("orbit-pages-v4")?.size ?? 0;
async function openedPage() {
  answer = { status: 200, body: "<html>robot</html>" };
  await go("/robots/r1");
  expect(pages()).toBeGreaterThan(0);
}
const kept = () => expect([pages() > 0, unsubscribe.mock.calls.length]).toEqual([true, 0]);
const cleared = () => expect([pages(), unsubscribe.mock.calls.length > 0]).toEqual([0, true]);

describe("service worker: whose device is it", () => {
  it("clears on Sign out, even when the server can't be reached", async () => {
    await openedPage();
    answer = null;
    expect(await go("/auth/signout", "POST")).toBeUndefined();
    cleared();
  });

  it("clears when the session is over (/login shows) and when a member was removed (/pending shows)", async () => {
    for (const path of ["/login?next=%2Frobots", "/pending"]) {
      unsubscribe.mockClear();
      await openedPage();
      answer = { status: 200, body: "<html>sign in</html>" };
      expect(await (await go(path))!.text()).toContain("sign in");
      cleared();
    }
  });

  it("keeps everything while sign-in is down, offline, or when /login sends a signed-in person on", async () => {
    await openedPage();
    for (const a of [{ status: 503 }, null, { status: 307, type: "opaqueredirect" }] satisfies Answer[]) {
      answer = a;
      await go("/login");
      kept();
    }
  });

  it("shows saved pages while sign-in is down, from the app's icon too", async () => {
    await openedPage();
    answer = { status: 503, body: "Sign-in is down" };
    expect(await (await go("/robots/r1"))!.text()).toContain("robot");
    const home = await go("/");
    expect([home!.status, home!.headers.get("location")]).toEqual([302, `${ORIGIN}/robots/r1`]);
    // Never opened here: the server's own page says what's wrong.
    expect(await (await go("/inventory"))!.text()).toContain("Sign-in is down");
  });
});
