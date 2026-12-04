// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Lending (database): set TEST_DATABASE_URL", () => {});
else
  describe("Lending (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { NothingToLend, addToLend, createLend, deleteLend, lendAgain, removeLent, returnLent } = await import("./lends");
    const { lentByItem, listLends } = await import("@/lib/data/lends");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Lender" }).returning();
    const [bearing, gear, empty] = await db
      .insert(schema.inventoryItems)
      .values([
        { name: "Lend test bearing", inStock: 10 },
        { name: "Lend test gear", inStock: 3 },
        { name: "Lend test empty", inStock: 0 },
      ])
      .returning();
    const ctx = { memberId: member.id, via: "ui" as const };
    const fields = { team: "5654", lentOn: "2026-12-04", returnBy: "2026-12-18", note: null, contactId: member.id };
    const stock = async (id: string) => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)))[0].inStock;
    const rows = async (lendId: string) => db.select().from(schema.lendItems).where(eq(schema.lendItems.lendId, lendId));
    const lendIds: string[] = [];

    afterAll(async () => {
      for (const id of lendIds) await db.delete(schema.lends).where(eq(schema.lends.id, id));
      for (const i of [bearing, gear, empty]) await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, i.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("takes lent items off the shelf, only what's there, and tags them", async () => {
      const { id } = await createLend(fields, [{ itemId: bearing.id, count: 4 }, { itemId: gear.id, count: 5 }, { itemId: empty.id, count: 1 }], ctx);
      lendIds.push(id);
      expect(await stock(bearing.id)).toBe(6);
      expect(await stock(gear.id)).toBe(0);
      const lent = await rows(id);
      expect(lent.map((r) => [r.itemId, r.count]).sort()).toEqual([[bearing.id, 4], [gear.id, 3]].sort());
      const moves = await db.select().from(schema.inventoryMoves).where(eq(schema.inventoryMoves.itemId, bearing.id));
      expect(moves).toMatchObject([{ delta: -4, reason: "lent" }]);
      const tags = await lentByItem();
      expect(tags.get(bearing.id)).toEqual({ count: 4, lendId: id });
      expect(tags.has(empty.id)).toBe(false);
      expect((await listLends()).find((l) => l.id === id)).toMatchObject({ team: "5654", lentOn: "2026-12-04", returnBy: "2026-12-18" });

      // More of the same item on the same lend grows its row.
      expect(await addToLend(id, [{ itemId: bearing.id, count: 2 }], ctx)).toBe(1);
      expect(await stock(bearing.id)).toBe(4);
      expect((await rows(id)).filter((r) => r.itemId === bearing.id)).toMatchObject([{ count: 6 }]);
    });

    it("refuses a lend with nothing on the shelf", async () => {
      await expect(createLend(fields, [{ itemId: empty.id, count: 2 }], ctx)).rejects.toBeInstanceOf(NothingToLend);
      expect((await listLends()).filter((l) => l.team === fields.team)).toHaveLength(1);
    });

    it("returns one item, then the rest when the lend is deleted", async () => {
      const id = lendIds[0];
      const gearRow = (await rows(id)).find((r) => r.itemId === gear.id)!;
      expect(await db.transaction((tx) => returnLent(tx, id, gearRow.id, ctx))).toBe(1);
      expect(await stock(gear.id)).toBe(3);
      expect((await rows(id)).find((r) => r.id === gearRow.id)?.returnedAt).toBeInstanceOf(Date);
      // Returning it again does nothing.
      expect(await db.transaction((tx) => returnLent(tx, id, gearRow.id, ctx))).toBe(0);
      expect(await stock(gear.id)).toBe(3);

      expect(await deleteLend(id, ctx)).toBe(true);
      expect(await stock(bearing.id)).toBe(10);
      expect(await rows(id)).toHaveLength(0);
      expect((await lentByItem()).has(bearing.id)).toBe(false);
    });

    it("lends custom parts by name, and takes a returned item back to lent", async () => {
      const { id } = await createLend(fields, [{ name: "Kraken X60", count: 2 }, { itemId: gear.id, count: 2 }], ctx);
      lendIds.push(id);
      expect(await stock(gear.id)).toBe(1);
      const lent = await rows(id);
      expect(lent.find((r) => !r.itemId)).toMatchObject({ name: "Kraken X60", count: 2 });
      expect((await lentByItem()).get(gear.id)).toEqual({ count: 2, lendId: id });

      await db.transaction((tx) => returnLent(tx, id, null, ctx));
      expect(await stock(gear.id)).toBe(3);
      const custom = (await rows(id)).find((r) => !r.itemId)!;
      const gearRow = (await rows(id)).find((r) => r.itemId === gear.id)!;
      expect(custom.returnedAt).toBeInstanceOf(Date);

      // Back to lent: off the shelf again onto the same lend; a custom part just goes out again.
      expect(await lendAgain(id, gearRow.id, ctx)).toBe(true);
      expect(await lendAgain(id, custom.id, ctx)).toBe(true);
      expect(await stock(gear.id)).toBe(1);
      const again = await rows(id);
      expect(again.filter((r) => !r.returnedAt).map((r) => [r.itemId, r.name, r.count]).sort()).toEqual([[gear.id, null, 2], [null, "Kraken X60", 2]].sort());
      // A row that isn't returned can't go back to lent twice.
      expect(await lendAgain(id, custom.id, ctx)).toBe(false);

      // Nothing on the shelf: refused, and the item stays returned.
      await db.transaction((tx) => returnLent(tx, id, null, ctx));
      const returned = (await rows(id)).find((r) => r.itemId === gear.id)!;
      await db.update(schema.inventoryItems).set({ inStock: 0 }).where(eq(schema.inventoryItems.id, gear.id));
      await expect(lendAgain(id, returned.id, ctx)).rejects.toBeInstanceOf(NothingToLend);
      expect((await rows(id)).find((r) => r.id === returned.id)?.returnedAt).toBeInstanceOf(Date);
      await db.update(schema.inventoryItems).set({ inStock: 3 }).where(eq(schema.inventoryItems.id, gear.id));
    });

    it("removes an item from a lend, back on the shelf when still out; the last one takes the lend", async () => {
      const { id } = await createLend(fields, [{ itemId: gear.id, count: 2 }, { name: "Spare battery", count: 1, imagePath: "inventory/photos/00000000-0000-4000-8000-000000000001.jpg" }], ctx);
      lendIds.push(id);
      expect(await stock(gear.id)).toBe(1);
      const gearRow = (await rows(id)).find((r) => r.itemId === gear.id)!;
      const custom = (await rows(id)).find((r) => !r.itemId)!;
      expect(await removeLent(id, gearRow.id, ctx)).toEqual({ lendGone: false, imagePath: null });
      expect(await stock(gear.id)).toBe(3);
      expect((await lentByItem()).has(gear.id)).toBe(false);
      expect(await removeLent(id, gearRow.id, ctx)).toBeNull();
      expect(await removeLent(id, custom.id, ctx)).toEqual({ lendGone: true, imagePath: "inventory/photos/00000000-0000-4000-8000-000000000001.jpg" });
      expect((await listLends()).some((l) => l.id === id)).toBe(false);
    });

    it("puts an item with variants back on the variants it came off", async () => {
      const [worn] = await db.insert(schema.inventoryConditions).values({ label: `Worn ${userId}`, color: "#f59e0b" }).returning();
      const variants = [
        { id: "a", conditionId: null, count: 2, note: null },
        { id: "b", conditionId: worn.id, count: 3, note: null },
      ];
      const [motor] = await db.insert(schema.inventoryItems).values({ name: "Lend test motor", inStock: 5, variants }).returning();
      try {
        const { id } = await createLend(fields, [{ itemId: motor.id, count: 4 }], ctx);
        lendIds.push(id);
        expect(await stock(motor.id)).toBe(1);
        expect((await rows(id)).map((r) => [r.variantId, r.count]).sort()).toEqual([["a", 2], ["b", 2]]);
        await db.transaction((tx) => returnLent(tx, id, null, ctx));
        const [back] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, motor.id));
        expect(back.inStock).toBe(5);
        expect(back.variants.map((v) => [v.id, v.count])).toEqual([["a", 2], ["b", 3]]);
      } finally {
        await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, motor.id));
        await db.delete(schema.inventoryConditions).where(eq(schema.inventoryConditions.id, worn.id));
      }
    });
  });
