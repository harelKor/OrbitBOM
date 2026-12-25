// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Ordering raw stock (database): set TEST_DATABASE_URL", () => {});
else
  describe("Ordering raw stock (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { robotRawStock } = await import("@/lib/data/rawStock");
    const { orderPieces } = await import("./restock");

    const tag = randomUUID().slice(0, 8);
    const category = `test-plates-${tag}`;
    await db.insert(schema.inventoryCategories).values({ id: category, label: `Plates ${tag}`, group: "consumables", sheet: true });
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `restock-${tag}@example.com`, name: "Orderer" }).returning();
    const [a, b] = await db.insert(schema.robots).values([{ name: `A ${tag}`, year: 2027, kind: "robot_a" }, { name: `B ${tag}`, year: 2027, kind: "robot_b" }]).returning();
    const [drive, arm, driveA] = await db.insert(schema.systems).values([{ robotId: b.id, name: "Drive" }, { robotId: b.id, name: "Arm" }, { robotId: a.id, name: "Drive" }]).returning();
    const items = await db
      .insert(schema.inventoryItems)
      .values([
        { name: `Plate ${tag}`, category, specs: { size: "500x900" }, inStock: 1 },
        { name: `Twice ${tag}`, category, specs: { size: "500x900" }, inStock: 0 },
        { name: `Season ${tag}`, category, specs: { size: "500x900" }, inStock: 1, seasonNeed: 4 },
      ])
      .returning();
    const [plate, twice, season] = items;
    const geometry = { shape: { kind: "plate" as const, t: 6.7, d1: 400, d2: 800 } };
    const make = async (systemId: string, itemId: string, over: Partial<typeof schema.parts.$inferInsert> = {}) =>
      (await db.insert(schema.parts).values({ systemId, onshapeName: `Part ${randomUUID()}`, classification: "inhouse", process1: "cnc", quantity: 2, inventoryItemId: itemId, geometry, ...over }).returning())[0];
    const cards = (itemId: string) => db.select().from(schema.parts).where(and(eq(schema.parts.inventoryItemId, itemId), eq(schema.parts.restock, true)));
    const group = async (itemId: string, over: { robotIds?: string[]; standIns?: string[] } = {}) => (await robotRawStock({ robotIds: [b.id], sizesOf: b.id, ...over })).groups.find((g) => g.itemId === itemId)!;
    const ctx = { memberId: member.id, via: "ui" as const };

    afterAll(async () => {
      await db.delete(schema.parts).where(inArray(schema.parts.inventoryItemId, items.map((i) => i.id)));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [a.id, b.id]));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, items.map((i) => i.id)));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, category));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("makes a card, raises it while nobody bought it, then makes another", async () => {
      await make(drive.id, plate.id);
      expect(await group(plate.id)).toMatchObject({ full: "p500x900", onOrder: 0 });
      expect(await orderPieces(plate.id, 2, 0, member.id)).toEqual({ made: true });
      expect((await group(plate.id)).onOrder).toBe(2);
      expect(await orderPieces(plate.id, 1, 2, member.id)).toEqual({ made: false });
      const [first, ...none] = await cards(plate.id);
      expect(none).toEqual([]);
      expect(first).toMatchObject({ designState: "Released", orderQty: 3 });

      await applyPartChanges([first.id], { status: "In Route" }, ctx);
      expect(await orderPieces(plate.id, 1, 3, member.id)).toEqual({ made: true });
      expect((await cards(plate.id)).map((c) => c.orderQty).sort()).toEqual([1, 3]);
      expect((await group(plate.id)).onOrder).toBe(4);

      // It arrives: the pieces are on the shelf, and no longer on order.
      await applyPartChanges([first.id], { status: "In Stock" }, ctx);
      const after = await group(plate.id);
      expect(after.onOrder).toBe(1);
      expect(after.sizes.find((s) => s.size === "p500x900")!.onShelf).toBe(4);
    });

    it("orders once when two people press on the same numbers", async () => {
      const res = await Promise.all([orderPieces(twice.id, 2, 0, member.id), orderPieces(twice.id, 2, 0, member.id)]);
      expect(res.filter((r) => "error" in r)).toHaveLength(1);
      expect((await cards(twice.id)).map((c) => c.orderQty)).toEqual([2]);
    });

    it("counts the season's need less the shelf and the orders", async () => {
      await make(arm.id, season.id);
      expect((await group(season.id)).seasonShort).toBe(3);
      await orderPieces(season.id, 2, 0, member.id);
      expect((await group(season.id)).seasonShort).toBe(1);
    });

    it("shows both robots, with a missing system twice, spares and their copies once", async () => {
      const own = await make(driveA.id, twice.id, { spareQty: 3 });
      await make(driveA.id, twice.id, { spareOf: own.id, quantity: 1 });
      const inArm = await make(arm.id, twice.id);
      const g = await group(twice.id, { robotIds: [b.id, a.id], standIns: [arm.id] });
      const of = (id: string) => g.parts.find((p) => p.partId === id);
      expect(of(own.id)).toMatchObject({ quantity: 4, spares: 2, forTwin: 0, robotName: a.name });
      expect(of(inArm.id)).toMatchObject({ quantity: 4, forTwin: 2, robotName: b.name });
      expect(g.parts).toHaveLength(3);
    });
  });
