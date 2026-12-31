// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("activity (database): set TEST_DATABASE_URL", () => {});
else
  describe("activity (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { loadActivity, loadSide, loadVisits, pruneVisits } = await import("./activity");

    const [m] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${randomUUID()}@test`, name: "Noa" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Activity bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const [part] = await db.insert(schema.parts).values({ systemId: system.id, isManual: true, displayName: "Roller plate" }).returning();
    const visit = randomUUID();
    const at = new Date();
    await db.insert(schema.partHistory).values([
      { partId: part.id, field: "designState", oldValue: "Released", newValue: "In process", memberId: m.id, via: "ui", batchId: visit, visitId: visit, page: "/robots/x/fab", at },
      { partId: part.id, field: "notes", oldValue: null, newValue: "hi", memberId: m.id, via: "ui", batchId: visit, visitId: visit, page: "/robots/x/fab", at },
    ]);
    await db.insert(schema.adminLog).values({ memberId: m.id, action: "Made admin", target: "Noa" });
    await db.insert(schema.memberVisits).values([
      { memberId: m.id, tab: "tab-12345678", path: "/robots/x/fab", device: "phone", opened: true },
      { memberId: m.id, tab: "tab-12345678", path: "/old", device: "phone", startedAt: new Date(Date.now() - 40 * 86_400_000), lastAt: new Date(Date.now() - 40 * 86_400_000) },
    ]);
    const from = new Date(Date.now() - 3_600_000);
    const to = new Date(Date.now() + 60_000);

    it("reads every source in one list, part edits by visit", async () => {
      const rows = await loadActivity({ from, to, memberId: m.id });
      const edit = rows.find((r) => r.key === `p:${visit}`);
      expect(edit).toMatchObject({ area: "fab", what: "Status → In process", subject: "Roller plate", count: 1 });
      expect(rows.some((r) => r.area === "admin" && r.what === "Made admin")).toBe(true);
      expect(rows.some((r) => r.area === "app")).toBe(true);
      expect((await loadActivity({ from, to, memberId: m.id, area: "admin" })).every((r) => r.area === "admin")).toBe(true);
    });

    it("gives a member's day and the side column", async () => {
      expect((await loadVisits(m.id, from, to)).map((v) => v.path)).toEqual(["/robots/x/fab"]);
      const side = await loadSide(from, to, m.id);
      expect(side.activeMembers).toEqual([expect.objectContaining({ memberId: m.id, pages: 1 })]);
    });

    it("forgets visits after 30 days", async () => {
      expect(await pruneVisits()).toBeGreaterThanOrEqual(1);
      expect((await loadVisits(m.id, new Date(0), to)).map((v) => v.path)).toEqual(["/robots/x/fab"]);
    });
  });
