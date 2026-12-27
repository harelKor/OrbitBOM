// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Take (database): set TEST_DATABASE_URL", () => {});
else
  describe("Take (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq, inArray } = await import("drizzle-orm");
    const { takeItem, TakeError } = await import("./take");
    const { placeSticker, scanSticker } = await import("@/lib/stickers/stickers");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const category = `test-take-${tag}`;
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Taker" }).returning();
    await db.insert(schema.inventoryCategories).values({ id: category, label: `Motors ${tag}`, group: "cots" });
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Take motor ${tag}`, category, inStock: 10 }).returning();
    const [robot, protos] = await db.insert(schema.robots).values([{ name: `Take bot ${tag}`, year: 2027 }, { name: `Protos ${tag}`, year: 2027, kind: "prototypes" as const }]).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const ctx = { memberId: member.id, via: "ui" as const, day: "2026-12-27" };
    const lines = (systemId: string) => db.select().from(schema.parts).where(and(eq(schema.parts.systemId, systemId), eq(schema.parts.inventoryItemId, item.id)));
    const stock = async () => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id)))[0].inStock;
    const team = `Team ${tag}`;

    afterAll(async () => {
      await db.delete(schema.lends).where(inArray(schema.lends.team, [team, `Open day ${tag}`]));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, protos.id]));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, category));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("puts what a system took on its BOM as In Stock, one line however often", async () => {
      expect(await takeItem(item.id, 2, { kind: "system", id: system.id }, ctx)).toMatchObject({ place: "Intake", counted: 0 });
      await takeItem(item.id, 1, { kind: "system", id: system.id }, ctx);
      expect(await lines(system.id)).toMatchObject([{ quantity: 3, designState: "In Stock", isManual: true, classification: "cots" }]);
      expect(await stock()).toBe(10); // held by the system, still counted
    });

    it("fills the BOM's own line instead of adding another", async () => {
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Shooter" }).returning();
      await db.insert(schema.parts).values({ systemId: s.id, displayName: "Motor", classification: "cots", inventoryItemId: item.id, quantity: 2 });
      expect((await takeItem(item.id, 1, { kind: "system", id: s.id }, ctx)).counted).toBe(1);
      expect(await lines(s.id)).toHaveLength(1);
      await takeItem(item.id, 2, { kind: "system", id: s.id }, ctx);
      expect(await lines(s.id)).toMatchObject([{ quantity: 2, designState: "In Stock" }]);
    });

    it("makes a new prototype once, only in a Prototypes project", async () => {
      await takeItem(item.id, 1, { kind: "prototype", robotId: protos.id, name: "Roller" }, ctx);
      await takeItem(item.id, 1, { kind: "prototype", robotId: protos.id, name: "roller" }, ctx);
      const made = await db.select().from(schema.systems).where(eq(schema.systems.robotId, protos.id));
      expect(made.map((s) => s.name)).toEqual(["Roller"]);
      expect(await lines(made[0].id)).toMatchObject([{ quantity: 2 }]);
      await expect(takeItem(item.id, 1, { kind: "prototype", robotId: robot.id, name: "X" }, ctx)).rejects.toThrow(TakeError);
    });

    it("lends to a team or another use, off the count, joining the open card", async () => {
      await takeItem(item.id, 2, { kind: "team", name: team }, ctx);
      await takeItem(item.id, 1, { kind: "team", name: team.toUpperCase() }, ctx);
      await takeItem(item.id, 1, { kind: "use", name: `Open day ${tag}` }, ctx);
      expect(await stock()).toBe(6);
      const lends = await db.select().from(schema.lends).where(inArray(schema.lends.team, [team, `Open day ${tag}`]));
      expect(lends.map((l) => l.kind).sort()).toEqual(["team", "use"]);
      await takeItem(item.id, 1, { kind: "lend", id: lends[0].id }, ctx);
      expect(await stock()).toBe(5);
    });

    it("refuses more than the count", async () => {
      await expect(takeItem(item.id, 50, { kind: "system", id: system.id }, ctx)).rejects.toThrow(/only 5/);
    });

    it("gives a drawer one code for good, which says when the drawer is gone", async () => {
      const [place] = await db.insert(schema.inventoryLocations).values({ name: `Drawer ${tag}` }).returning();
      const [a] = await placeSticker(place.id);
      const [b] = await placeSticker(place.id);
      expect(a.content).toMatchObject({ kind: "place", name: `Drawer ${tag}` });
      expect(b.content.code).toBe(a.content.code);
      expect(await scanSticker(a.content.code)).toMatchObject({ kind: "place", placeId: place.id, gone: false });
      await db.delete(schema.inventoryLocations).where(eq(schema.inventoryLocations.id, place.id));
      expect(await scanSticker(a.content.code)).toMatchObject({ kind: "place", gone: true });
      await db.delete(schema.stickers).where(eq(schema.stickers.code, a.content.code));
    });
  });
