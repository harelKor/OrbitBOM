import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { isPanelScope, normalizeUserCode, panelCookieHeaders, panelScopeToken, panelSessionValue, PANEL_MAX_AGE, readPanelSession, showUserCode, newUserCode } from "./panelSession";

beforeAll(() => {
  process.env.ONSHAPE_TOKEN_KEY = "k".repeat(40);
});

describe("panel session cookie", () => {
  it("carries the member and the epoch it was signed in at", () => {
    expect(readPanelSession(panelSessionValue("m1", 3))).toEqual({ memberId: "m1", epoch: 3 });
  });

  it("refuses a changed epoch, member or signature", () => {
    const [id, epoch, exp, mac] = panelSessionValue("m1", 3).split(".");
    expect(epoch).toBe("3");
    expect(readPanelSession([id, "4", exp, mac].join("."))).toBeNull();
    expect(readPanelSession(["m2", epoch, exp, mac].join("."))).toBeNull();
    expect(readPanelSession([id, epoch, exp, mac.slice(1) + "A"].join("."))).toBeNull();
    expect(readPanelSession(undefined)).toBeNull();
  });

  it("runs out after its lifetime", () => {
    const now = Date.now();
    const value = panelSessionValue("m1", 0, now);
    expect(readPanelSession(value, now + (PANEL_MAX_AGE - 60) * 1000)).not.toBeNull();
    expect(readPanelSession(value, now + (PANEL_MAX_AGE + 60) * 1000)).toBeNull();
  });

  it("never reads the old cookie (no epoch, old key)", () => {
    const old = createHmac("sha256", "k".repeat(40)).update("orbitbom panel session").digest();
    const payload = `m1.${Math.floor(Date.now() / 1000) + 3600}`;
    expect(readPanelSession(`${payload}.${createHmac("sha256", old).update(payload).digest("base64url")}`)).toBeNull();
  });

  it("is set on the panel's two paths only, and drops the old site-wide one", () => {
    const lines = panelCookieHeaders("v");
    expect(lines.filter((l) => l.startsWith("orbit_panel_session=v;")).map((l) => /Path=([^;]+)/.exec(l)?.[1])).toEqual(["/onshape/panel", "/api/panel"]);
    expect(lines.every((l) => /HttpOnly; Secure; SameSite=None; Partitioned/.test(l))).toBe(true);
    expect(lines.find((l) => l.startsWith("orbit_panel=;"))).toMatch(/Path=\/;.*Max-Age=0/);
    expect(panelCookieHeaders("").every((l) => l.includes("Max-Age=0"))).toBe(true);
  });

  it("marks panel requests with a keyed token a client can't make up", () => {
    expect(isPanelScope(panelScopeToken())).toBe(true);
    expect(isPanelScope("1")).toBe(false);
    expect(isPanelScope(null)).toBe(false);
  });
});

describe("typed sign-in code", () => {
  it("reads codes typed loosely, and refuses look-alikes and wrong lengths", () => {
    const code = newUserCode();
    expect(code).toMatch(/^[34679ABCDEFGHJKMNPQRTUVWXY]{8}$/);
    expect(normalizeUserCode(showUserCode(code).toLowerCase())).toBe(code);
    expect(normalizeUserCode(` ${code.slice(0, 4)} ${code.slice(4)} `)).toBe(code);
    expect(normalizeUserCode("K7PQ4XW")).toBeNull();
    expect(normalizeUserCode("K0PQ4XWM")).toBeNull();
  });
});
