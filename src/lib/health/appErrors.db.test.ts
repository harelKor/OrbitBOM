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

    afterAll(async () => {
      await db.delete(schema.appErrors);
    });

    it("keeps a path without its query or the MCP token", () => {
      expect(safePath("/api/mcp/secret-token/x?code=1")).toBe("/api/mcp/…/x");
      expect(safePath("/robots/1?tab=2")).toBe("/robots/1");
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
  });
