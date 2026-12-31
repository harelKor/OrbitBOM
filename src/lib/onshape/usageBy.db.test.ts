// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is replaced by a fake fetch.
// The clock is moved to 2031 so this file's days never touch the ones other tests count on.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Onshape calls by flow and member (database): set TEST_DATABASE_URL", () => {});
else
  describe("Onshape calls by flow and member (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2031-06-15T12:00:00Z"));
    const { db, schema } = await import("@/db");
    const { and, eq, gte, inArray } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { onshapeClient } = await import("./client");
    const { monthUsage } = await import("./usageBy");
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 200 }));

    const made = await Promise.all(
      ["Flow Tester A", "Flow Tester B"].map(async (name) => {
        const userId = randomUUID();
        const [m] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name, onshapeConnected: true }).returning();
        await db.insert(schema.onshapeTokens).values({ memberId: m.id, accessTokenEnc: encrypt("a"), refreshTokenEnc: encrypt("r"), expiresAt: new Date(Date.now() + 3600_000) });
        return m;
      }),
    );
    const [a, b] = made;
    const base = "https://cad.onshape.com";
    const ids = made.map((m) => m.id);
    const days = ["2031-06-01", "2031-06-15"];

    afterAll(async () => {
      await db.delete(schema.onshapeUsageBy).where(inArray(schema.onshapeUsageBy.memberId, ids));
      await db.delete(schema.onshapeUsage).where(inArray(schema.onshapeUsage.day, days));
      await db.delete(schema.members).where(inArray(schema.members.id, ids));
      vi.useRealTimers();
    });

    it("counts each call on its member's line for its flow, with automatic ones apart", async () => {
      const check = onshapeClient(a.id, base, { priority: true, flow: "check-bom" });
      await check.json("documents");
      await check.json("documents");
      await onshapeClient(a.id, base, { background: true }).json("documents");
      await onshapeClient(b.id, base, { flow: "files" }).json("documents");
      await onshapeClient(b.id, base).json("documents");

      const rows = await db.select().from(schema.onshapeUsageBy).where(and(inArray(schema.onshapeUsageBy.memberId, ids), gte(schema.onshapeUsageBy.day, days[0])));
      const line = (id: string, flow: string) => rows.find((r) => r.memberId === id && r.flow === flow);
      expect(line(a.id, "check-bom")).toMatchObject({ day: "2031-06-15", calls: 2, background: 0 });
      expect(line(a.id, "background")).toMatchObject({ calls: 1, background: 1 });
      expect(line(b.id, "files")).toMatchObject({ calls: 1 });
      expect(line(b.id, "other")).toMatchObject({ calls: 1 });
      // The team's own count is unchanged in how it works: 5 calls today.
      const [team] = await db.select().from(schema.onshapeUsage).where(eq(schema.onshapeUsage.day, days[1]));
      expect(team.calls).toBe(5);
    });

    it("gives Profile this month's split: everyone's to admins, the member's own to the rest", async () => {
      // Earlier this month, before the split was kept: only in the team's count.
      await db.insert(schema.onshapeUsage).values({ day: days[0], calls: 7 });
      const admin = await monthUsage({ id: a.id, isAdmin: true });
      expect(admin.month).toBe("2031-06");
      expect(admin.total).toBe(12);
      expect(admin.unsplit).toBe(7);
      expect(admin.flows[0]).toEqual({ label: "Update BOM", calls: 2 });
      expect(admin.flows.slice(1).map((f) => [f.label, f.calls]).sort((x, y) => String(x[0]).localeCompare(String(y[0])))).toEqual([
        ["Files and exports", 1],
        ["Other", 1],
        ["Other automatic work", 1],
      ]);
      expect(admin.members.map((m) => [m.name, m.calls, m.you])).toEqual([
        ["Flow Tester A", 3, true],
        ["Flow Tester B", 2, false],
      ]);
      const member = await monthUsage({ id: b.id, isAdmin: false });
      expect(member.members).toEqual([{ id: b.id, name: "Flow Tester B", calls: 2, you: true }]);
      expect(member.total).toBe(12);
    });
  });
