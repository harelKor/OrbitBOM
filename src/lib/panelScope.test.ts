import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";
import { inPanelScope, panelApiTarget, PANEL_VIA, viaPanel } from "./panelScope";

describe("panel cookie scope", () => {
  it("covers the panel's pages and its own API only", () => {
    for (const p of ["/onshape/panel", "/onshape/panel/insert", "/api/panel/login", "/api/panel/x/robots/r1/model"]) expect(inPanelScope(p)).toBe(true);
    for (const p of ["/", "/onshape/connect", "/onshape/panelx", "/api/panelx", "/robots/r1", "/api/robots/r1/model", "/settings"]) expect(inPanelScope(p)).toBe(false);
  });

  it("lets the panel reach only the API routes on its list", () => {
    expect(panelApiTarget("/api/panel/x/robots/abc-1/model")).toBe("/api/robots/abc-1/model");
    expect(panelApiTarget("/api/panel/x/robots/abc/model/version")).toBe("/api/robots/abc/model/version");
    expect(panelApiTarget("/api/panel/x/systems/s1/preview")).toBe("/api/systems/s1/preview");
    expect(panelApiTarget("/api/panel/x/onshape/update-cost")).toBe("/api/onshape/update-cost");
    expect(panelApiTarget("/api/panel/x/fab-now")).toBe("/api/fab-now");
    expect(panelApiTarget("/api/panel/x/review-snips")).toBe("/api/review-snips");
    expect(panelApiTarget("/api/panel/x/parts/p1/story")).toBe("/api/parts/p1/story");
    expect(panelApiTarget("/api/panel/x/parts/p1/note-photo")).toBe("/api/parts/p1/note-photo");
    expect(panelApiTarget("/api/panel/x/parts/p1/released-by")).toBe("/api/parts/p1/released-by");
    expect(panelApiTarget("/api/panel/x/reads/loadPartWindow")).toBe("/api/reads/loadPartWindow");
    expect(panelApiTarget("/api/panel/x/client-error")).toBe("/api/client-error");
    for (const p of ["/api/panel/x/search", "/api/panel/x/parts/shapes", "/api/panel/x/reads/setupFactsOf", "/api/panel/x/members/team", "/api/panel/x/robots/r/design-check", "/api/panel/x/robots/../search", "/api/panel/x/mcp/t", "/api/panel/login"])
      expect(panelApiTarget(p)).toBeNull();
  });

  it("rewrites the panel's fetches of listed routes, query kept", () => {
    expect(viaPanel("/api/robots/r1/model?model=basepart")).toBe("/api/panel/x/robots/r1/model?model=basepart");
    expect(viaPanel("/api/onshape/update-cost?systemId=s&exact=1")).toBe("/api/panel/x/onshape/update-cost?systemId=s&exact=1");
    expect(viaPanel("/api/panel/login")).toBe("/api/panel/login");
    expect(viaPanel("/api/search?q=x")).toBe("/api/search?q=x");
    expect(viaPanel("/onshape/panel?x=1")).toBe("/onshape/panel?x=1");
  });

  it("is mapped to the real route inside the server, by next.config.ts", async () => {
    // A beforeFiles rewrite, after the proxy has checked the list (2026-12-21: the proxy's own
    // rewrite left the server behind Caddy).
    const rewrites = await nextConfig.rewrites!();
    const before = Array.isArray(rewrites) ? [] : rewrites.beforeFiles;
    expect(before).toContainEqual({ source: `${PANEL_VIA}:path*`, destination: "/api/:path*" });
  });
});
