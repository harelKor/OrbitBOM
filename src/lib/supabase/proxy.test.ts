import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Signed out of Google (as inside Onshape's iframe).
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { getClaims: async () => ({ data: { claims: null } }) } }) }));

const { updateSession } = await import("./proxy");
const { panelScopeToken } = await import("@/lib/panelSession");

beforeAll(() => {
  process.env.ONSHAPE_TOKEN_KEY = "q".repeat(40);
});

const run = (path: string, headers: Record<string, string> = {}) => updateSession(new NextRequest(`https://orbit.test${path}`, { headers }));
const scopeOf = (res: Response) => res.headers.get("x-middleware-request-x-orbit-panel-scope");

describe("proxy: the panel cookie's scope", () => {
  it("marks panel requests for getMember", async () => {
    const res = await run("/onshape/panel?documentId=d");
    expect(scopeOf(res)).toBe(panelScopeToken());
    expect(scopeOf(await run("/api/panel/logout"))).toBe(panelScopeToken());
  });

  it("drops a mark the client sent anywhere else", async () => {
    const forged = { "x-orbit-panel-scope": panelScopeToken()! };
    const res = await run("/login", forged);
    expect(res.headers.get("x-middleware-override-headers")?.split(",")).not.toContain("x-orbit-panel-scope");
    expect(scopeOf(res)).toBeNull();
    // Signed out, a site page still goes to /login: the panel cookie no longer lets anyone in.
    const page = await run("/robots", { ...forged, cookie: "orbit_panel_session=x; orbit_panel=y" });
    expect(page.headers.get("location")).toContain("/login");
  });

  it("lets /api/panel/x/<route> through when it's on the list, marked", async () => {
    const res = await run("/api/panel/x/robots/r1/model?model=basepart");
    // Passed on, never rewritten here: a proxy rewrite went out to https://localhost:3000 behind
    // Caddy and failed (2026-12-21). next.config.ts maps the path inside the server.
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(scopeOf(res)).toBe(panelScopeToken());
    expect((await run("/api/panel/x/search?q=a")).status).toBe(404);
    // Only the panel's own routes and the listed ones exist under /api/panel.
    for (const p of ["/api/panel/X/search", "/api/panel/X/robots/r1/model", "/api/panel/anything", "/api/panel/x"]) expect((await run(p)).status, p).toBe(404);
    for (const p of ["/api/panel/login", "/api/panel/logout", "/api/panel/version"]) expect((await run(p)).headers.get("x-middleware-next"), p).toBe("1");
    // The route itself, asked directly, isn't marked.
    expect(scopeOf(await run("/api/robots/r1/model"))).toBeNull();
  });
});
