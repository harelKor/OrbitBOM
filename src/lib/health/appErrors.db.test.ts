// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("server error log (database): set TEST_DATABASE_URL", () => {});
else
  describe("server error log (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { recordAppError, errorsLastHour, safePath, ERROR_ALERT_COUNT } = await import("./appErrors");
    const { BROWSER_PER_MINUTE, errorText, recordBrowserError, reportError } = await import("./appErrors");
    const { RefusedError } = await import("@/lib/refused");
    const { TeamBudgetError } = await import("@/lib/onshape/client");

    afterAll(async () => {
      await db.delete(schema.appErrors);
    });

    it("keeps a path without its query or the MCP token", () => {
      expect(safePath("/api/mcp/secret-token/x?code=1")).toBe("/api/mcp/…/x");
      expect(safePath("/robots/1?tab=2")).toBe("/robots/1");
      expect(safePath("/invite/secret")).toBe("/invite/…");
    });

    it("records errors, skips Next's redirects, and counts the last hour", async () => {
      await db.delete(schema.appErrors);
      await recordAppError({ message: "redirect", digest: "NEXT_REDIRECT;replace;/x;307;" });
      expect(await errorsLastHour()).toBe(0);
      for (let i = 0; i < ERROR_ALERT_COUNT; i++) await recordAppError({ message: `Error: boom ${i}`, digest: "123", path: "/robots?x=1", method: "GET", kind: "render" });
      expect(await errorsLastHour()).toBe(ERROR_ALERT_COUNT);
      const [row] = await db.select().from(schema.appErrors).limit(1);
      expect(row).toMatchObject({ path: "/robots", method: "GET", kind: "render" });
    });

    it("says why a query failed, without the values it was given", () => {
      const err = Object.assign(new Error("Failed query: select 1\nparams: secret,2"), { cause: new Error("connection refused") });
      expect(errorText(err)).toBe("Error: Failed query: select 1 (connection refused)");
      expect(errorText("odd")).toBe("odd");
    });

    it("counts errors the code caught, not answers to a member", async () => {
      await db.delete(schema.appErrors);
      vi.spyOn(console, "error").mockImplementation(() => {});
      const refused = new RefusedError("Only an admin can do this.");
      await recordAppError({ message: String(refused), digest: refused.digest, path: "/ai-logs", kind: "action" });
      await reportError("Drawing failed", refused);
      await reportError("Drawing failed", new TeamBudgetError("day", false));
      expect(await errorsLastHour()).toBe(0);
      await reportError("Drawing failed", new Error("no such file"));
      const [row] = await db.select().from(schema.appErrors);
      expect(row).toMatchObject({ message: "Error: no such file", path: "Drawing failed", kind: "caught" });
      expect(await errorsLastHour()).toBe(1);
    });

    it("keeps browser crashes few and out of the alarm", async () => {
      await db.delete(schema.appErrors);
      const rows = async () => (await db.select().from(schema.appErrors)).length;
      // One page crashing in a loop, then a page whose message is new each time, then the whole team.
      for (let i = 0; i < 40; i++) await recordBrowserError("m1", { message: "TypeError: same", path: "/fab" });
      expect(await rows()).toBe(BROWSER_PER_MINUTE.member);
      for (let i = 0; i < 40; i++) await recordBrowserError("m2", { message: `TypeError: ${i}`, path: "/fab" });
      expect(await rows()).toBe(2 * BROWSER_PER_MINUTE.member);
      for (let i = 0; i < 100; i++) await recordBrowserError(`p${i}`, { message: `TypeError: p${i}`, path: "/bom" });
      expect(await rows()).toBe(BROWSER_PER_MINUTE.all);
      expect(await errorsLastHour()).toBe(0);
    });

    it("writes the same server error a few times an hour, enough for the alarm", async () => {
      await db.delete(schema.appErrors);
      for (let i = 0; i < 20; i++) await recordAppError({ message: "Error: loop", path: "/cots", kind: "render" });
      const n = await errorsLastHour();
      expect(n).toBeGreaterThanOrEqual(ERROR_ALERT_COUNT);
      expect(n).toBeLessThan(10);
    });
  });
