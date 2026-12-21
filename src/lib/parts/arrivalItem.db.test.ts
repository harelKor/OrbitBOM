// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A COTS part with no inventory item whose order arrives becomes an item of its own (Harel,
// 2026-12-21), instead of reaching In Stock with nothing on the shelf.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("COTS arrival makes an item (database): set TEST_DATABASE_URL", () => {});
else
  describe("COTS arrival makes an item (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("./apply");

    const tag = randomUUID().slice(0, 8);
    const gears = `test-gears-${tag}`;
    const raw = `test-raw-${tag}`;
    await db.insert(schema.inventoryCategories).values([
      { id: gears, label: `Gears ${tag}`, group: "cots" },
      { id: raw, label: `Raw ${tag}`, group: "consumables" },
    ]);
    const [robot] = await db.insert(schema.robots).values({ name: `Arrival bot ${tag}`, year: 2027 }).returning();
    const [s1, s2] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Drive" }, { robotId: robot.id, name: "Arm" }]).returning();
    const ctx = { memberId: null, via: "mcp" as const };
    const key = `d${tag}:e:p`;

    const part = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const item = async (id: string) => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)))[0];
    const itemsKeyed = () => db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.onshapeKey, key));

    afterAll(async () => {
      const linked = await db.select({ id: schema.parts.inventoryItemId }).from(schema.parts).innerJoin(schema.systems, eq(schema.systems.id, schema.parts.systemId)).where(eq(schema.systems.robotId, robot.id));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      const ids = linked.flatMap((l) => (l.id ? [l.id] : []));
      if (ids.length) await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, ids));
      await db.delete(schema.inventoryCategories).where(inArray(schema.inventoryCategories.id, [gears, raw]));
    });

    const [gear] = await db
      .insert(schema.parts)
      .values({
        systemId: s1.id,
        onshapeName: "62t Aluminum Spur Gear (20 DP, 1/2\" Hex Bore)",
        displayName: `62T 20DP Hex Gear ${tag}`,
        classification: "cots",
        cotsCategory: gears,
        quantity: 4,
        stockCount: 1,
        designState: "In Route",
        cotsLinks: [{ url: "https://example.com/62t-gear" }],
        unitPrice: 12.5,
        sourceDid: `d${tag}`,
        sourceEid: "e",
        onshapePartId: "p",
      })
      .returning();

    it("makes one item from the part, links it and puts what arrived on the shelf", async () => {
      const { batchId } = await applyPartChanges([gear.id], { status: "In Stock" }, ctx);
      const after = await part(gear.id);
      expect(after.designState).toBe("In Stock");
      expect(after.inventoryItemId).toBeTruthy();
      const made = await item(after.inventoryItemId!);
      expect(made).toMatchObject({ name: `62T 20DP Hex Gear ${tag}`, category: gears, price: 12.5, onshapeKey: key, cotsLinks: [{ url: "https://example.com/62t-gear" }] });
      // The card's own count (1) and the 3 it ordered.
      expect(made.inStock).toBe(4);
      const moves = await db.select().from(schema.inventoryMoves).where(eq(schema.inventoryMoves.itemId, made.id));
      expect(moves.filter((m) => m.reason === "received")).toMatchObject([{ delta: 3, partId: gear.id, batchId }]);
      // The link is an edit like any other: in the part's history, in the arrival's batch.
      const history = await db.select().from(schema.partHistory).where(and(eq(schema.partHistory.batchId, batchId), eq(schema.partHistory.partId, gear.id)));
      expect(history.find((h) => h.field === "inventoryItemId")).toMatchObject({ oldValue: null, newValue: made.id });
      expect(await itemsKeyed()).toHaveLength(1);
    });

    it("takes the arrival back off the shelf when it leaves In Stock within a day", async () => {
      const itemId = (await part(gear.id)).inventoryItemId!;
      await applyPartChanges([gear.id], { status: "Arrived" }, ctx);
      expect((await item(itemId)).inStock).toBe(1);
      expect((await part(gear.id)).inventoryItemId).toBe(itemId);
      // Arriving again fills the same item, not a new one.
      await applyPartChanges([gear.id], { status: "In Stock" }, ctx);
      expect((await item(itemId)).inStock).toBe(4);
      expect(await itemsKeyed()).toHaveLength(1);
    });

    it("adds a later order of the same part to its item", async () => {
      const itemId = (await part(gear.id)).inventoryItemId!;
      await db.update(schema.parts).set({ cotsInStockAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) }).where(eq(schema.parts.id, gear.id));
      await applyPartChanges([gear.id], { status: "In Order List" }, ctx);
      expect((await item(itemId)).inStock).toBe(4);
      await applyPartChanges([gear.id], { status: "In Stock", orderQty: 5 }, ctx);
      expect((await item(itemId)).inStock).toBe(9);
      expect(await itemsKeyed()).toHaveLength(1);
    });

    it("gives one card's parts across systems one item", async () => {
      const [a, b] = await db
        .insert(schema.parts)
        .values([s1, s2].map((s) => ({ systemId: s.id, onshapeName: `Bearing ${tag}`, classification: "cots" as const, cotsCategory: gears, quantity: 2, designState: "Arrived" })))
        .returning();
      await applyPartChanges([a.id, b.id], { status: "In Stock" }, ctx);
      const [pa, pb] = [await part(a.id), await part(b.id)];
      expect(pa.inventoryItemId).toBeTruthy();
      expect(pb.inventoryItemId).toBe(pa.inventoryItemId);
      expect((await item(pa.inventoryItemId!)).inStock).toBe(4);
    });

    it("leaves Raw Stock alone: a material isn't the part", async () => {
      const [tube] = await db.insert(schema.parts).values({ systemId: s1.id, onshapeName: `Box tube ${tag}`, classification: "cots", cotsCategory: raw, quantity: 1, designState: "In Route" }).returning();
      await applyPartChanges([tube.id], { status: "In Stock" }, ctx);
      const after = await part(tube.id);
      expect(after.designState).toBe("In Stock");
      expect(after.inventoryItemId).toBeNull();
    });
  });
