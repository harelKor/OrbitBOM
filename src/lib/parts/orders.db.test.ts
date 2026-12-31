// Runs against a real Postgres when TEST_DATABASE_URL is set.
// What an order's amount does from the order to the shelf (2026-12-24): a delivery in two boxes, an
// amount left over from an order that's behind it, and an order whose item was deleted.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, updateTag: () => {} }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }), headers: async () => new Headers() }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const me = vi.hoisted(() => ({ id: "", isAdmin: true, team: "build" }));
vi.mock("@/lib/auth", async (original) => ({ ...(await original<object>()), requireMember: async () => me, getMember: async () => me }));
vi.mock("@/lib/mode", async (original) => ({ ...(await original<object>()), requireCapability: async () => me }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Orders (database): set TEST_DATABASE_URL", () => {});
else
  describe("Orders (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { asc, eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("./apply");
    const { applyUndo, planUndo } = await import("./undo");

    const userId = randomUUID();
    const tag = userId.slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Buyer" }).returning();
    me.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Orders bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Drive" }).returning();
    const ctx = { memberId: member.id, via: "ui" as const };
    const items: string[] = [];
    // A part of 10 on an item of its own with `inStock` on the shelf.
    const order = async (inStock: number, over: Partial<typeof schema.parts.$inferInsert> = {}) => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Bearing ${randomUUID()}`, inStock }).returning();
      items.push(item.id);
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: `B ${randomUUID()}`, classification: "cots", quantity: 10, designState: "In Order List", inventoryItemId: item.id, ...over }).returning();
      return {
        id: part.id,
        itemId: item.id,
        set: (changes: Parameters<typeof applyPartChanges>[1]) => applyPartChanges([part.id], changes, ctx),
        now: async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, part.id)))[0],
        stock: async () => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id)))[0].inStock,
        history: async () => (await db.select().from(schema.cotsOrderHistory).where(eq(schema.cotsOrderHistory.partId, part.id)).orderBy(asc(schema.cotsOrderHistory.arrivedAt))).map((h) => [h.quantity, !!h.arrivedAt]),
      };
    };

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.cotsOrderHistory).where(inArray(schema.cotsOrderHistory.inventoryItemId, items));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, items));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("a part counted In Stock from the shelf adds nothing to it", async () => {
      for (const from of [{ fromStock: true as const }, { fromShelfPrompt: true as const }]) {
        const o = await order(10, { designState: "In Route", orderQty: 10 });
        await o.set({ status: "In Stock", ...from });
        expect((await o.now()).designState).toBe("In Stock");
        expect(await o.stock()).toBe(10);
      }
      const o = await order(10, { designState: "In Route", orderQty: 10 });
      await o.set({ status: "In Stock" }); // the order itself does
      expect(await o.stock()).toBe(20);
    });

    it("a delivery in two boxes: each goes on the shelf once, the rest stays In Route", async () => {
      const o = await order(0);
      await o.set({ status: "In Route" });
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 10 });
      const { batchId } = await o.set({ status: "In Stock", arrivedQty: 6 });
      expect(await o.stock()).toBe(6);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 4 });
      expect(await o.history()).toEqual([[6, true], [4, false]]);
      // Undo brings the box back; then it came again.
      const undo = (await planUndo(batchId))!;
      await applyUndo(undo.reverts, member.id, "ui", undo.batches);
      expect(await o.stock()).toBe(0);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 10 });
      expect(await o.history()).toEqual([[10, false]]);
      await o.set({ status: "In Stock", arrivedQty: 6 });
      await o.set({ status: "In Stock", arrivedQty: 4 });
      expect(await o.stock()).toBe(10);
      expect((await o.now()).designState).toBe("In Stock");
      expect(await o.history()).toEqual([[6, true], [4, true]]);
    });

    it("some of an order that was never set In Route, and more than was ordered", async () => {
      const o = await order(2);
      await o.set({ status: "In Stock", arrivedQty: 5 });
      expect(await o.stock()).toBe(7);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 3 });
      expect(await o.history()).toEqual([[5, true], [3, false]]);
      await o.set({ status: "In Stock", arrivedQty: 7 });
      expect(await o.stock()).toBe(14);
      expect((await o.now()).designState).toBe("In Stock");
    });

    it("counting an order in with the card's + doesn't add it again when it's set In Stock", async () => {
      const { stepShelfStock } = await import("@/app/(app)/inventory/actions");
      const o = await order(0, { quantity: 3 });
      await o.set({ status: "In Route" });
      await stepShelfStock([o.id], 1);
      await stepShelfStock([o.id], 1);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 1 });
      await stepShelfStock([o.id], -1);
      expect(await o.now()).toMatchObject({ orderQty: 2 });
      await o.set({ status: "In Stock" });
      expect(await o.stock()).toBe(3);
      // The last one counted ends the order by itself.
      const p = await order(0, { quantity: 2 });
      await p.set({ status: "In Route" });
      await stepShelfStock([p.id], 1);
      await stepShelfStock([p.id], 1);
      expect((await p.now()).designState).toBe("In Stock");
      expect(await p.stock()).toBe(2);
    });

    // NQ-4, NQ-5: "+" counts down a typed amount before In Route too; "−" never raises the order.
    it("+ counts down a typed amount in every ordering status, and − gives back only what + counted", async () => {
      const { stepShelfStock } = await import("@/app/(app)/inventory/actions");
      const o = await order(5, { orderQty: 4 });
      await stepShelfStock([o.id], -1);
      expect(await o.now()).toMatchObject({ designState: "In Order List", orderQty: 4 });
      for (let i = 0; i < 2; i++) await stepShelfStock([o.id], 1);
      expect(await o.now()).toMatchObject({ orderQty: 2 });
      await stepShelfStock([o.id], -1);
      expect(await o.now()).toMatchObject({ orderQty: 3 });
      await o.set({ status: "In Stock" });
      expect(await o.stock()).toBe(5 - 1 + 2 - 1 + 3);
      // Ordering more than the robot needs: covering the need doesn't end the order.
      const big = await order(0, { quantity: 1, orderQty: 3 });
      for (let i = 0; i < 2; i++) await stepShelfStock([big.id], 1);
      expect(await big.now()).toMatchObject({ designState: "In Order List", orderQty: 1 });
      await stepShelfStock([big.id], 1);
      expect((await big.now()).designState).toBe("In Stock");
      expect(await big.history()).toEqual([[3, true]]);
      const route = await order(5);
      await route.set({ status: "In Route" });
      await stepShelfStock([route.id], -1);
      expect(await route.now()).toMatchObject({ orderQty: 5 });
    });

    // NQ-8: the second answer for the same box.
    it("refuses an answer for an amount that isn't on its way any more", async () => {
      const { updateCotsParts } = await import("@/app/(app)/cots/actions");
      const { spreadArrived } = await import("@/lib/cotsArrival");
      const o = await order(0, { designState: "In Route", orderQty: 10 });
      const six = spreadArrived([{ id: o.id, amount: 10 }], 6);
      expect(await updateCotsParts(six)).toEqual({});
      expect(await updateCotsParts(six)).toEqual({ error: "This order changed: 4 still on the way, not 10. Check what came and answer again." });
      expect(await updateCotsParts(spreadArrived([{ id: o.id, amount: 10 }], 10))).toHaveProperty("error");
      expect(await o.stock()).toBe(6);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 4 });
      const rest = spreadArrived([{ id: o.id, amount: 4 }], 4);
      expect(await updateCotsParts(rest)).toEqual({});
      expect(await updateCotsParts(rest)).toEqual({}); // both said it all came
      expect(await updateCotsParts(spreadArrived([{ id: o.id, amount: 4 }], 2))).toHaveProperty("error");
      expect(await o.stock()).toBe(10);
    });

    // NQ-9, NQ-11
    it("Undo of the first box after the second: that box is still on its way", async () => {
      const o = await order(0);
      await o.set({ status: "In Route" });
      const first = await o.set({ status: "In Stock", arrivedQty: 6 });
      await o.set({ status: "In Stock", arrivedQty: 4 });
      const undo = (await planUndo(first.batchId))!;
      const redo = await applyUndo(undo.reverts, member.id, "ui", undo.batches);
      expect(await o.stock()).toBe(4);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 6 });
      expect(await o.history()).toEqual([[4, true], [6, false]]);
      const again = (await planUndo(redo))!;
      await applyUndo(again.reverts, member.id, "ui", again.batches);
      expect(await o.stock()).toBe(10);
      expect((await o.now()).designState).toBe("In Stock");
    });
    it("Order History says how many came when it was more", async () => {
      const o = await order(0);
      await o.set({ status: "In Route" });
      const { batchId } = await o.set({ status: "In Stock", arrivedQty: 12 });
      expect(await o.history()).toEqual([[12, true]]);
      const undo = (await planUndo(batchId))!;
      await applyUndo(undo.reverts, member.id, "ui", undo.batches);
      expect(await o.history()).toEqual([[10, false]]);
      expect(await o.stock()).toBe(0);
    });

    // CODE-3: a made part bought first orders what Orders shows, in history and on arrival too.
    it("one amount for a made part bought first", async () => {
      const o = await order(4, { classification: "inhouse", process1: "cots", addedProcesses: [{ machine: "cnc", done: 0, qa: false }] });
      const { orderAmount } = await import("@/lib/cots");
      expect(orderAmount({ quantity: 10, stockCount: 0, shelf: { sheet: false, covered: 4, inStock: 4, total: 10 } })).toBe(6);
      await o.set({ status: "In Route" });
      expect(await o.history()).toEqual([[6, false]]);
      await o.set({ status: "In Stock", arrivedQty: 3 });
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 3 });
      expect(await o.history()).toEqual([[3, true], [3, false]]);
    });

    // NQ-10
    it("keeps an amount typed after the last order arrived", async () => {
      const o = await order(0);
      await o.set({ status: "In Route" });
      await o.set({ status: "In Stock" });
      const old = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
      await db.update(schema.parts).set({ cotsInStockAt: old }).where(eq(schema.parts.id, o.id));
      await o.set({ orderQty: 7 });
      await o.set({ status: "In Order List" });
      expect((await o.now()).orderQty).toBe(7);
    });

    it("a new order of the part works its amount out again; a mis-tap keeps it", async () => {
      const o = await order(0);
      await o.set({ orderQty: 25 });
      await o.set({ status: "In Route" });
      await o.set({ status: "In Stock" });
      expect(await o.stock()).toBe(25);
      await o.set({ status: "In Route" }); // taken back within the day
      expect(await o.now()).toMatchObject({ orderQty: 25 });
      expect(await o.stock()).toBe(0);
      await o.set({ status: "In Stock" });
      await db.update(schema.parts).set({ cotsInStockAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000), quantity: 30 }).where(eq(schema.parts.id, o.id));
      await o.set({ status: "In Order List" });
      expect((await o.now()).orderQty).toBeNull();
      await o.set({ status: "In Route" });
      expect((await o.now()).orderQty).toBe(5);
    });

    it("taken back before it was placed: a kept amount goes, a typed one stays", async () => {
      const kept = await order(0);
      await kept.set({ status: "In Route" });
      await kept.set({ status: "Released" });
      expect((await kept.now()).orderQty).toBeNull();
      const typed = await order(0);
      await typed.set({ orderQty: 12 });
      await typed.set({ status: "In Route" });
      await typed.set({ status: "Released" });
      expect((await typed.now()).orderQty).toBe(12);
    });

    it("an order whose item was deleted arrives and becomes an item again", async () => {
      const { updateCotsParts } = await import("@/app/(app)/cots/actions");
      const o = await order(0, { orderQty: 10, designState: "In Route" });
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, o.itemId));
      expect(await updateCotsParts([{ id: o.id, changes: { status: "In Stock" } }])).not.toHaveProperty("error");
      const after = await o.now();
      expect(after.designState).toBe("In Stock");
      expect(after.inventoryItemId).toBeTruthy();
      items.push(after.inventoryItemId!);
      expect((await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, after.inventoryItemId!)))[0].inStock).toBe(10);
    });

    // CAD's new amount, as the sync saves it: the order on its way keeps what was bought.
    const raise = async (o: Awaited<ReturnType<typeof order>>, quantity: number) => {
      const { keptAmounts } = await import("./keptAmounts");
      const kept = await db.transaction(async (tx) => keptAmounts(tx, [{ part: await o.now(), quantity }]));
      await applyPartChanges([o.id], { quantity, ...(kept.has(o.id) && { orderQty: kept.get(o.id) }) }, { memberId: member.id, via: "sync" });
    };
    const undoOf = async (batchId: string) => {
      const undo = (await planUndo(batchId))!;
      await applyUndo(undo.reverts, member.id, "ui", undo.batches);
      return undo;
    };

    it("CAD raised it on its way: what still misses goes back to the Order List when it arrives", async () => {
      const o = await order(0, { quantity: 4 });
      await o.set({ status: "In Route" });
      await raise(o, 10);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 4, quantity: 10 });
      const { batchId, rest } = await o.set({ status: "In Stock" });
      expect(rest).toEqual([{ partId: o.id, more: 6 }]);
      expect(await o.stock()).toBe(4);
      expect(await o.now()).toMatchObject({ designState: "In Order List", orderQty: null, takenQty: 4 });
      expect(await o.history()).toEqual([[4, true]]);
      // Undo: the box is on its way again.
      await undoOf(batchId);
      expect(await o.stock()).toBe(0);
      expect(await o.now()).toMatchObject({ designState: "In Route", orderQty: 4, takenQty: 0 });
      expect(await o.history()).toEqual([[4, false]]);
      // Again, then the rest is bought and arrives: a card of its own, and nothing counted twice.
      await o.set({ status: "In Stock" });
      await o.set({ status: "In Route" });
      expect(await o.now()).toMatchObject({ orderQty: 6 });
      await o.set({ status: "In Stock" });
      expect(await o.stock()).toBe(10);
      expect((await o.now()).designState).toBe("In Stock");
      expect((await o.history()).sort()).toEqual([[4, true], [6, true]]);
    });

    it("raised on its way, but the shelf has the rest, or fewer were ordered on purpose: it's in stock", async () => {
      const o = await order(6, { quantity: 6 });
      await o.set({ status: "In Order List", orderQty: 4 });
      await o.set({ status: "In Route" });
      await raise(o, 10);
      await o.set({ status: "In Stock" });
      expect((await o.now()).designState).toBe("In Stock");
      const p = await order(0);
      await p.set({ orderQty: 4 });
      await p.set({ status: "In Route" });
      await p.set({ status: "In Stock" });
      expect((await p.now()).designState).toBe("In Stock");
      expect(await p.stock()).toBe(4);
    });

    it("a part CAD removed on its way: received to the shelf, or cancelled and undone", async () => {
      const { cancelRemovedOrder, updateCotsParts } = await import("@/app/(app)/cots/actions");
      const { listCotsParts } = await import("@/lib/data/parts");
      const { usageOf } = await import("@/lib/data/inventory");
      const shown = async (id: string) => (await listCotsParts()).parts.some((p) => p.id === id);
      const gone = async () => {
        const o = await order(0, { quantity: 4 });
        await o.set({ status: "In Route" });
        await db.update(schema.parts).set({ removedFromCadAt: new Date() }).where(eq(schema.parts.id, o.id));
        return o;
      };
      const o = await gone();
      expect(await shown(o.id)).toBe(true);
      expect((await usageOf([o.itemId])).usage.get(o.itemId)).toMatchObject({ need: 0, onOrder: 4 });
      expect((await updateCotsParts([{ id: o.id, changes: { status: "Released" } }])).error).toBeTruthy();
      await o.set({ status: "In Stock" });
      expect(await o.stock()).toBe(4);
      expect(await shown(o.id)).toBe(false);
      expect((await usageOf([o.itemId])).usage.get(o.itemId)?.onOrder ?? 0).toBe(0);

      const c = await gone();
      expect(await cancelRemovedOrder(c.id)).toEqual({});
      expect(await shown(c.id)).toBe(false);
      expect((await cancelRemovedOrder(c.id)).error).toBeTruthy();
      const [last] = (await db.select().from(schema.partHistory).where(eq(schema.partHistory.partId, c.id))).filter((h) => h.newValue === "Not Started");
      await undoOf(last.batchId);
      expect(await c.now()).toMatchObject({ designState: "In Route", orderQty: 4 });
      expect(await shown(c.id)).toBe(true);
    });
  });
