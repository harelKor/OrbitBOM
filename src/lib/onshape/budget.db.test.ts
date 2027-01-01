// Runs against a real Postgres when TEST_DATABASE_URL is set. Onshape is replaced by a fake fetch.
// The clock is moved to 2030 so this file's "today" never touches the day other tests count on.
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.unmock("@/config/onshapeBudget"); // the real pacing (src/test/onshapeBudget.ts)
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Onshape call budget (database): set TEST_DATABASE_URL", () => {});
else
  describe("Onshape call budget (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.ONSHAPE_TOKEN_KEY = randomBytes(32).toString("base64");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2030-01-02T12:00:00Z"));
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { encrypt } = await import("@/lib/crypto");
    const { allowMoreToday, onshapeClient, QuotaError, TeamBudgetError, teamUsage } = await import("./client");
    const { ALLOW_MORE_CALLS, BACKGROUND_SHARE, MOST_A_DAY, PROTECTED_CALLS, YEARLY_CALLS, pacedDailyCap } = await import("@/config/onshapeBudget");
    // Nothing used before today.
    const TEAM_DAILY_CALLS = pacedDailyCap(0, "2030-01-02");
    let status = 200;
    let body = "{}";
    let sent = 0;
    vi.stubGlobal("fetch", async () => {
      sent++;
      return new Response(body, { status });
    });

    const days = ["2030-01-01", "2030-01-02", "2030-03-01"];
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Budget Tester", onshapeConnected: true }).returning();
    await db.insert(schema.onshapeTokens).values({ memberId: member.id, accessTokenEnc: encrypt("a"), refreshTokenEnc: encrypt("r"), expiresAt: new Date(Date.now() + 3600_000) });
    const base = "https://cad.onshape.com";
    const setToday = (calls: number) =>
      db.insert(schema.onshapeUsage).values({ day: days[1], calls }).onConflictDoUpdate({ target: schema.onshapeUsage.day, set: { calls } });

    afterAll(async () => {
      await db.delete(schema.apiUsage).where(inArray(schema.apiUsage.day, days));
      await db.delete(schema.onshapeUsage).where(inArray(schema.onshapeUsage.day, days));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
      vi.useRealTimers();
    });

    it("stops thumbnails and previews first, keeping the rest of the day for Update BOM", async () => {
      await setToday(Math.floor(TEAM_DAILY_CALLS * BACKGROUND_SHARE));
      await expect(onshapeClient(member.id, base, { background: true }).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
      await onshapeClient(member.id, base).json("documents");
      const [row] = await db.select().from(schema.onshapeUsage).where(eq(schema.onshapeUsage.day, days[1]));
      expect(row.calls).toBe(Math.floor(TEAM_DAILY_CALLS * BACKGROUND_SHARE) + 1);

      await setToday(TEAM_DAILY_CALLS);
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
      // A refused call isn't counted.
      const [after] = await db.select().from(schema.onshapeUsage).where(eq(schema.onshapeUsage.day, days[1]));
      expect(after.calls).toBe(TEAM_DAILY_CALLS);

      // Update BOM / Update CAD go on past the day's share, and stop at the most a day gets.
      await onshapeClient(member.id, base, { priority: true }).json("documents");
      await setToday(MOST_A_DAY);
      await expect(onshapeClient(member.id, base, { priority: true }).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
    });

    it("lets the panel's quick Update BOM check past the day's share, not the background one", async () => {
      const { checkSystem } = await import("@/lib/versions/detect");
      const id = "a".repeat(24);
      const [robot] = await db.insert(schema.robots).values({ name: "Budget robot", year: 2030 }).returning();
      try {
        const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Budget system", assemblyUrl: `${base}/documents/${id}/w/${id}/e/${id}`, docMicroversions: { [id]: "mv" } }).returning();
        body = '{"microversion":"mv"}';
        await setToday(TEAM_DAILY_CALLS);
        await expect(checkSystem(system.id, member.id, { force: false })).rejects.toBeInstanceOf(TeamBudgetError);
        expect((await checkSystem(system.id, member.id, { force: false, priority: true })).unchanged).toBe(true);
      } finally {
        body = "{}";
        await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      }
    });

    it("lets one member use the whole team's day", async () => {
      await setToday(TEAM_DAILY_CALLS - 1);
      await db.update(schema.onshapeTokens).set({ callsToday: TEAM_DAILY_CALLS - 1, callsDay: days[1] }).where(eq(schema.onshapeTokens.memberId, member.id));
      await onshapeClient(member.id, base).json("documents");
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
      // Their updates go on past the day's share, and a refused call isn't counted as theirs.
      await onshapeClient(member.id, base, { priority: true }).json("documents");
      const [token] = await db.select().from(schema.onshapeTokens).where(eq(schema.onshapeTokens.memberId, member.id));
      expect(token.callsToday).toBe(TEAM_DAILY_CALLS + 1);
    });

    it("goes on past the share when an admin allowed more, automatic work not", async () => {
      await setToday(TEAM_DAILY_CALLS);
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toThrow(/ask an admin to allow more today/);
      await allowMoreToday();
      expect((await teamUsage()).cap).toBe(TEAM_DAILY_CALLS + ALLOW_MORE_CALLS);
      await onshapeClient(member.id, base).json("documents");
      await expect(onshapeClient(member.id, base, { background: true }).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
      await setToday(TEAM_DAILY_CALLS + ALLOW_MORE_CALLS);
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toBeInstanceOf(TeamBudgetError);
      // A second press adds as much again.
      await allowMoreToday();
      await onshapeClient(member.id, base).json("documents");
    });

    it("reads part data on an update's allowance, unless it's the nightly refresh", async () => {
      const { refreshPartData } = await import("./thumbnails");
      const id = "b".repeat(24);
      const [robot] = await db.insert(schema.robots).values({ name: "Budget data robot", year: 2030 }).returning();
      try {
        const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Budget data", assemblyUrl: `${base}/documents/${id}/w/${id}/e/${id}` }).returning();
        await db.insert(schema.parts).values({ systemId: system.id, onshapePartId: "A", onshapeName: "A", sourceDid: id, sourceWvm: "v", sourceWid: id, sourceEid: id, quantity: 1 });
        await setToday(MOST_A_DAY - 100);
        sent = 0;
        await refreshPartData(system.id, member.id, { priority: false }).catch(() => {});
        expect(sent).toBe(0);
        await refreshPartData(system.id, member.id).catch(() => {});
        expect(sent).toBeGreaterThan(0);
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      }
    });

    it("keeps the year's last calls for updates, from 1 March", async () => {
      await setToday(0);
      await db.insert(schema.onshapeUsage).values({ day: days[0], calls: YEARLY_CALLS - PROTECTED_CALLS });
      vi.setSystemTime(new Date("2030-01-02T12:02:00Z")); // past the one-minute cache of the year's count
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toThrow(/kept for Update BOM/);
      await expect(onshapeClient(member.id, base, { priority: true }).json("documents")).rejects.toThrow(/kept for Update BOM/);
      vi.setSystemTime(new Date("2030-03-01T12:00:00Z"));
      await db.update(schema.onshapeTokens).set({ expiresAt: new Date(Date.now() + 3600_000) }).where(eq(schema.onshapeTokens.memberId, member.id));
      await expect(onshapeClient(member.id, base).json("documents")).rejects.toThrow(/kept for Update BOM/);
      await onshapeClient(member.id, base, { priority: true }).json("documents");
      expect((await teamUsage()).forUpdates).toBe(MOST_A_DAY - 1);
    });

    it("stops calling for an hour once Onshape says the year is used up", async () => {
      status = 402;
      await expect(onshapeClient(member.id, base, { priority: true }).json("documents")).rejects.toBeInstanceOf(QuotaError);
      status = 200;
      sent = 0;
      await expect(onshapeClient(member.id, base, { priority: true }).json("documents")).rejects.toBeInstanceOf(QuotaError);
      expect(sent).toBe(0);
      expect(await teamUsage()).toMatchObject({ usedUp: true, forUpdates: 0 });
      // Then it looks again: raised or renewed, everything goes on.
      vi.setSystemTime(new Date("2030-03-01T13:01:00Z"));
      await db.update(schema.onshapeTokens).set({ expiresAt: new Date(Date.now() + 3600_000) }).where(eq(schema.onshapeTokens.memberId, member.id));
      await onshapeClient(member.id, base, { priority: true }).json("documents");
      expect((await teamUsage()).usedUp).toBe(false);
    });

    it("stops everything once the year's allowance is used", async () => {
      await db.update(schema.onshapeUsage).set({ calls: YEARLY_CALLS }).where(eq(schema.onshapeUsage.day, days[0]));
      vi.setSystemTime(new Date("2030-03-01T13:05:00Z"));
      for (const priority of [false, true]) await expect(onshapeClient(member.id, base, { priority }).json("documents")).rejects.toThrow(/has used this year's Onshape calls/);
    });
  });
