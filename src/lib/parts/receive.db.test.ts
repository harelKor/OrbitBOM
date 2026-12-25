// Runs against a real Postgres when TEST_DATABASE_URL is set.
// An order arriving in part (audit ORD-6): what's here reaches the shelf once, and the rest waits,
// goes back to be bought, or is let go.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("receiving an order (database): set TEST_DATABASE_URL", () => {});
else
  describe("receiving an order (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { asc, eq, inArray } = await import("drizzle-orm");
    const { receiveOrders } = await import("./receive");
    const { applyPartChanges } = await import("./apply");
    const { applyUndo, planUndo } = await import("./undo");
    const tag = randomUUID().slice(0, 8);
    const [me] = await db.insert(schema.members).values({ userId: randomUUID(), name: `Buyer ${tag}`, email: `${tag}@test.local` }).returning();
    const itemIds: string[] = [];
    const partIds: string[] = [];
    afterAll(async () => {
      await db.delete(schema.parts).where(inArray(schema.parts.id, partIds));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, itemIds));
      await db.delete(schema.members).where(eq(schema.members.id, me.id));
    });
    // An item with none on the shelf and parts of it on their way.
    const order = async (...quantities: number[]) => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Belt ${randomUUID().slice(0, 6)}` }).returning();
      itemIds.push(item.id);
      const made = await db
        .insert(schema.parts)
        .values(quantities.map((quantity) => ({ systemId: null, isManual: true, displayName: item.name, classification: "cots" as const, inventoryItemId: item.id, quantity, designState: "In Order List" })))
        .returning();
      partIds.push(...made.map((p) => p.id));
      await applyPartChanges(made.map((p) => p.id), { status: "In Route" }, { memberId: me.id, via: "ui" });
      return { itemId: item.id, ids: made.map((p) => p.id) };
    };
    const stock = async (id: string) => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)))[0].inStock;
    const part = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const cards = (id: string) => db.select().from(schema.cotsOrderHistory).where(eq(schema.cotsOrderHistory.partId, id)).orderBy(asc(schema.cotsOrderHistory.createdAt));

    it("counts in what came and waits for the rest", async () => {
      const { itemId, ids } = await order(10);
      expect(await receiveOrders([{ ids, got: 6, expect: 10, rest: "coming" }], me.id)).toMatchObject({ shelved: 6 });
      expect(await stock(itemId)).toBe(6);
      expect(await part(ids[0])).toMatchObject({ designState: "In Route", orderQty: 4 });
      expect((await cards(ids[0])).map((c) => [c.quantity, !!c.arrivedAt])).toEqual([[4, false], [6, true]]);
      // The second box.
      await receiveOrders([{ ids, got: 4, expect: 4, rest: "coming" }], me.id);
      expect(await stock(itemId)).toBe(10);
      expect((await part(ids[0])).designState).toBe("In Stock");
      expect((await cards(ids[0])).every((c) => c.arrivedAt)).toBe(true);
    });

    it("refuses a second count of the same box", async () => {
      const { itemId, ids } = await order(10);
      await receiveOrders([{ ids, got: 6, expect: 10, rest: "coming" }], me.id);
      expect(await receiveOrders([{ ids, got: 6, expect: 10, rest: "coming" }], me.id)).toHaveProperty("error");
      expect(await stock(itemId)).toBe(6);
      await receiveOrders([{ ids, got: 4, expect: 4, rest: "coming" }], me.id);
      expect(await receiveOrders([{ ids, got: 4, expect: 4, rest: "coming" }], me.id)).toHaveProperty("error");
      expect(await stock(itemId)).toBe(10);
    });

    it("sends what isn't coming back to be bought, or lets it go", async () => {
      const a = await order(10);
      await receiveOrders([{ ids: a.ids, got: 6, expect: 10, rest: "again" }], me.id);
      expect(await part(a.ids[0])).toMatchObject({ designState: "In Order List", orderQty: 4 });
      expect((await cards(a.ids[0])).map((c) => c.quantity)).toEqual([6]);
      const b = await order(10);
      await receiveOrders([{ ids: b.ids, got: 6, expect: 10, rest: "drop" }], me.id);
      expect((await part(b.ids[0])).designState).toBe("In Stock");
      expect(await stock(b.itemId)).toBe(6);
    });

    it("spreads a line over its systems, and takes more than was ordered", async () => {
      const { itemId, ids } = await order(4, 6);
      await receiveOrders([{ ids, got: 5, expect: 10, rest: "coming" }], me.id);
      expect(await stock(itemId)).toBe(5);
      expect((await part(ids[0])).designState).toBe("In Stock");
      expect(await part(ids[1])).toMatchObject({ designState: "In Route", orderQty: 5 });
      const more = await order(4);
      await receiveOrders([{ ids: more.ids, got: 5, expect: 4, rest: "coming" }], me.id);
      expect(await stock(more.itemId)).toBe(5);
    });

    it("comes off the shelf again when it's undone", async () => {
      const { itemId, ids } = await order(10);
      const r = await receiveOrders([{ ids, got: 6, expect: 10, rest: "coming" }], me.id);
      const plan = await planUndo((r as { batchId: string }).batchId);
      await applyUndo(plan!.reverts, me.id, "ui", plan!.batches);
      expect(await stock(itemId)).toBe(0);
      expect(await part(ids[0])).toMatchObject({ designState: "In Route", orderQty: 10 });
      expect((await cards(ids[0])).map((c) => [c.quantity, !!c.arrivedAt])).toEqual([[10, false]]);
    });
  });
