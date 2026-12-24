// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Picking a Raw Stock material that has run out orders it and puts COTS first (Harel, 2026-12-24).
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("run-out material (database): set TEST_DATABASE_URL", () => {});
else
  describe("run-out material (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq, inArray } = await import("drizzle-orm");
    const { applyMemberChanges } = await import("./runOut");
    const { orderAmount } = await import("@/lib/cots");

    const tag = randomUUID().slice(0, 8);
    const sheets = `test-sheets-${tag}`;
    const blocks = `test-blocks-${tag}`;
    const hardware = `test-hw-${tag}`;
    await db.insert(schema.inventoryCategories).values([
      { id: sheets, label: `Sheets ${tag}`, group: "consumables", sheet: true },
      { id: blocks, label: `Blocks ${tag}`, group: "consumables" },
      { id: hardware, label: `Hardware ${tag}`, group: "hardware" },
    ]);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `runout-${tag}@example.com`, name: "Run out" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Run out bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const items = await db
      .insert(schema.inventoryItems)
      .values([
        { name: `Tube ${tag}`, category: sheets, inStock: 0 },
        { name: `Block ${tag}`, category: blocks, inStock: 0 },
        { name: `Plate ${tag}`, category: sheets, inStock: 2 },
        { name: `Bolt ${tag}`, category: hardware, inStock: 0 },
      ])
      .returning();
    const [tube, block, plate, bolt] = items;
    const make = async (over: Partial<typeof schema.parts.$inferInsert> = {}) =>
      (await db.insert(schema.parts).values({ systemId: system.id, onshapeName: `Part ${randomUUID()}`, classification: "inhouse", process1: "laser", quantity: 3, designState: "Released", ...over }).returning())[0];
    const part = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const orders = (itemId: string) => db.select().from(schema.parts).where(and(eq(schema.parts.inventoryItemId, itemId), eq(schema.parts.restock, true)));
    const pick = (ids: string[], item: { id: string; name: string }) => applyMemberChanges(ids.map((id) => ({ id, changes: { material: item.name, inventoryItemId: item.id } })), member.id);

    afterAll(async () => {
      await db.delete(schema.parts).where(inArray(schema.parts.inventoryItemId, items.map((i) => i.id)));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, items.map((i) => i.id)));
      await db.delete(schema.inventoryCategories).where(inArray(schema.inventoryCategories.id, [sheets, blocks, hardware]));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("orders one tube and puts COTS before the part's own process", async () => {
      const p = await make();
      const { message } = await pick([p.id], tube);
      expect(message).toContain("sent 1 to Released");
      const after = await part(p.id);
      expect(after).toMatchObject({ process1: "cots", orderQty: 0, inventoryItemId: tube.id, classification: "inhouse" });
      expect(after.addedProcesses.map((x) => x.machine)).toEqual(["laser"]);
      const cards = await orders(tube.id);
      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({ designState: "Released", classification: "cots" });
      expect(orderAmount({ ...cards[0], shelf: { sheet: true, covered: 0, inStock: 0, total: 0 } })).toBe(1);
    });

    it("doesn't order it twice for the next part", async () => {
      const p = await make();
      const { message } = await pick([p.id], tube);
      expect(message).toContain("already on order");
      expect((await part(p.id)).process1).toBe("cots");
      expect(await orders(tube.id)).toHaveLength(1);
    });

    it("orders what every picked part needs when it's counted in units", async () => {
      const [a, b] = [await make(), await make({ quantity: 2 })];
      await pick([a.id, b.id], block);
      expect(await orders(block.id)).toMatchObject([{ quantity: 5, orderQty: null }]);
    });

    it("leaves alone a material in stock, hardware, a part being made and an edit that sets the process", async () => {
      const [a, b, c, d] = [await make(), await make(), await make({ doneProcess1: 1, designState: null }), await make()];
      expect(await pick([a.id], plate)).toEqual({});
      expect((await part(a.id)).process1).toBe("laser");
      await pick([b.id], bolt);
      expect((await part(b.id)).process1).toBe("laser");
      expect(await orders(bolt.id)).toHaveLength(0);
      expect(await pick([c.id], tube)).toEqual({});
      expect(await part(c.id)).toMatchObject({ process1: "laser", inventoryItemId: tube.id });
      await applyMemberChanges([{ id: d.id, changes: { material: tube.name, inventoryItemId: tube.id, process1: "cnc" } }], member.id);
      expect((await part(d.id)).process1).toBe("cnc");
    });
  });
