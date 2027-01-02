// Runs against a real Postgres when TEST_DATABASE_URL is set.
// What Members shows, when a part's status last changed, and a round of Find it (Harel, 2027-01-02).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("members (database): set TEST_DATABASE_URL", () => {});
else
  describe("members (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { memberStats } = await import("@/lib/data/memberStats");
    const { findDay, keepPlay } = await import("@/lib/data/find");
    const { applyPartChanges } = await import("@/lib/parts/apply");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const ids: { member: string; robot: string; part: string; zone: string } = { member: "", robot: "", part: "", zone: "" };
    const name = `Maker ${tag}`;
    beforeAll(async () => {
      ids.member = (await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name, isAdmin: true }).returning())[0].id;
      ids.robot = (await db.insert(schema.robots).values({ name: `Bot ${tag}`, year: 2027 }).returning())[0].id;
      const [system] = await db.insert(schema.systems).values({ robotId: ids.robot, name: "Arm" }).returning();
      ids.part = (await db.insert(schema.parts).values({ systemId: system.id, onshapeName: `Plate ${tag}`, quantity: 3, classification: "inhouse", process1: "cnc", material: "6mm" }).returning())[0].id;
      const [group] = await db.insert(schema.partGroups).values({ robotId: ids.robot, name: `#1 ${tag}`, machine: "cnc", madeBy: name }).returning();
      await db.insert(schema.groupMembers).values({ groupId: group.id, partId: ids.part, keySnapshot: {} as never });
      ids.zone = (await db.insert(schema.inventoryLocations).values({ name: `Zone ${tag}`, outline: [[0, 0], [10, 0], [10, 10]] }).returning())[0].id;
      const spots = await db.insert(schema.inventoryLocations).values([1, 2, 3, 4, 5, 6].map((n) => ({ name: `Drawer ${tag} ${n}`, parentId: ids.zone, kind: "drawer" as const, spotX: 0.1 * n, spotY: 0.5 }))).returning();
      await db.insert(schema.inventoryItems).values(spots.map((s, i) => ({ name: `Thing ${tag} ${i}`, inStock: 2, locationId: s.id })));
    });
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, ids.robot));
      const spots = await db.select({ id: schema.inventoryLocations.id }).from(schema.inventoryLocations).where(eq(schema.inventoryLocations.parentId, ids.zone));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.locationId, spots.map((s) => s.id)));
      await db.delete(schema.inventoryLocations).where(eq(schema.inventoryLocations.parentId, ids.zone));
      await db.delete(schema.inventoryLocations).where(eq(schema.inventoryLocations.id, ids.zone));
      await db.delete(schema.members).where(eq(schema.members.id, ids.member));
    });

    const statusAt = async () => (await db.select({ at: schema.parts.statusAt }).from(schema.parts).where(eq(schema.parts.id, ids.part)))[0].at;

    it("keeps when the status last changed, and only then", async () => {
      const ctx = { memberId: ids.member, via: "ui" as const };
      expect(await statusAt()).toBeNull();
      await applyPartChanges([ids.part], { status: "Released" }, ctx);
      const released = await statusAt();
      expect(released).not.toBeNull();
      await applyPartChanges([ids.part], { note: "edge up" }, ctx);
      expect(await statusAt()).toEqual(released);
      await applyPartChanges([ids.part], { add: { doneProcess1: 2 } }, ctx);
      expect((await statusAt())!.getTime()).toBeGreaterThan(released!.getTime());
    });

    it("counts what the member made and released", async () => {
      const s = (await memberStats([{ id: ids.member, name }])).get(ids.member)!;
      expect(s.made).toBe(2);
      expect(s.batches).toBe(0);
      expect(s.released).toBe(1);
      expect(s.recent[0]).toMatchObject({ machine: "cnc", pieces: 2, done: false });
      // Someone who may see only their own gets nothing of this member's.
      expect([...(await memberStats([{ id: ids.member, name }, { id: randomUUID(), name: "Other" }], randomUUID())).keys()]).toEqual([]);
    });

    it("keeps one round of Find it a day, with the points counted here", async () => {
      const before = await findDay(ids.member);
      expect(before.items).toHaveLength(5);
      expect(before.mine).toBeNull();
      const answers = before.items.map((i, n) => ({ item: i.id, place: n === 0 ? null : i.place }));
      expect(await keepPlay(ids.member, answers, 42)).toEqual({});
      await keepPlay(ids.member, before.items.map((i) => ({ item: i.id, place: i.place })), 1);
      const after = await findDay(ids.member);
      expect(after.mine).toMatchObject({ points: 12, outOf: 15 });
      expect(after.streak).toBe(1);
      expect(after.board.find((b) => b.me)).toMatchObject({ name, seconds: 42 });
      expect((await keepPlay(ids.member, [{ item: randomUUID(), place: null }], 1)).error).toBeTruthy();
    });
  });
