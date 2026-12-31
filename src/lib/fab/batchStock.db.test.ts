// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A batch takes its sheet off the shelf and gives back the offcut (plan/batch-stock-moves.md).
import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ id: "", name: "Sheet Tester" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/mode", () => ({ requireCapability: async () => who, statusChangeDenied: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("A batch's sheet (database): set TEST_DATABASE_URL", () => {});
else
  describe("A batch's sheet (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const actions = await import("@/app/(app)/groups/actions");
    const { batchStockInfos, stockWindow } = await import("./batchStock");
    const { restockShort, takenForBatches, usageOf } = await import("@/lib/data/inventory");

    const tag = randomUUID().slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}@t.org`, name: who.name }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Sheet bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const [sheets, tubes] = [`sheet-${tag}`, `tube-${tag}`];
    await db.insert(schema.inventoryCategories).values([
      { id: sheets, label: `Plates ${tag}`, group: "consumables", sheet: true },
      { id: tubes, label: `Tubes ${tag}`, group: "consumables", sheet: true },
    ]);
    const made: string[] = [];
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      if (made.length) await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, made));
      await db.delete(schema.inventoryCategories).where(inArray(schema.inventoryCategories.id, [sheets, tubes]));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    type Pieces = { size: string; count: number }[];
    const itemOf = async (pieces: Pieces, inStock: number, over: Partial<typeof schema.inventoryItems.$inferInsert> = {}) => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Plate ${randomUUID().slice(0, 6)}`, category: sheets, specs: { size: "1000x2000" }, inStock, pieces, ...over }).returning();
      made.push(item.id);
      return item.id;
    };
    const batchOf = async (itemId: string, designState = "Released") => {
      const [part] = await db
        .insert(schema.parts)
        .values({ systemId: system.id, onshapeName: `Part ${tag}`, material: "6mm", inventoryItemId: itemId, quantity: 2, process1: "laser", designState, geometry: { shape: { kind: "plate", d1: 200, d2: 150, t: 6 } } as never })
        .returning();
      const [group] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Laser 1/1", machine: "laser" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: group.id, partId: part.id, keySnapshot: {} });
      return group.id;
    };
    const stamp = async (id: string) => (await batchStockInfos([id])).get(id)!.stamp;
    const lines = async (id: string) => (await batchStockInfos([id])).get(id)!.lines;
    const shelf = async (id: string) => {
      const [i] = await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id));
      return { inStock: i.inStock, pieces: (i.pieces as Pieces).filter((p) => p.count > 0) };
    };
    const moves = async (id: string) => (await db.select().from(schema.inventoryMoves).where(eq(schema.inventoryMoves.itemId, id))).map((m) => m.reason).sort();
    const start: Pieces = [{ size: "f12", count: 2 }, { size: "p300x500", count: 1 }];
    let item = "";
    beforeEach(async () => {
      item = await itemOf(start, 2.075);
    });

    it("takes the sheet, keeps the offcut and undoes both exactly", async () => {
      const b = await batchOf(item);
      expect(await actions.takeBatchStock(b, await stamp(b), [{ size: "p300x500", count: 1 }])).toEqual({});
      expect(await shelf(item)).toEqual({ inStock: 2, pieces: [{ size: "f12", count: 2 }] });
      expect(await lines(b)).toMatchObject([{ open: true, plate: true, taken: [{ label: "300×500", count: 1 }], by: who.name }]);
      expect(await actions.keepBatchOffcut(b, await stamp(b), ["p300x180"])).toEqual({});
      expect((await shelf(item)).inStock).toBeCloseTo(2.027, 4);
      expect(await lines(b)).toMatchObject([{ open: false, kept: ["300×180"] }]);
      expect(await actions.keepBatchOffcut(b, await stamp(b), ["p300x180"])).toHaveProperty("error");
      expect(await moves(item)).toEqual(["returned", "used"]);
      const [line] = await lines(b);
      expect(await actions.undoBatchStock(b, await stamp(b), line.id)).toEqual({});
      const back = await shelf(item);
      expect(back.inStock).toBeCloseTo(2.075, 4);
      expect(back.pieces).toEqual(start);
      expect((await batchStockInfos([b])).get(b)).toMatchObject({ lines: [], undone: true });
    });

    it("asks about parts that joined, and about what failed QA, and takes a sheet only for those", async () => {
      const b = await batchOf(item);
      await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }]);
      const [first] = await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.groupId, b));
      expect(await lines(b)).toMatchObject([{ cutFor: { parts: [first.partId] } }]);
      const other = await batchOf(item);
      await db.update(schema.groupMembers).set({ groupId: b }).where(eq(schema.groupMembers.groupId, other));
      expect((await lines(b))[0].cutFor!.parts).toEqual([first.partId]);
      expect(await actions.sameBatchStock(b, "an older page")).toHaveProperty("error");
      expect(await actions.sameBatchStock(b, await stamp(b))).toEqual({});
      expect((await lines(b))[0].cutFor!.parts).toHaveLength(2);
      await actions.keepBatchOffcut(b, await stamp(b), []);
      // One of them fails QA: the next sheet is for that part alone, and the first one's answer stays.
      await db.insert(schema.qaChecks).values({ partId: first.partId, stage: "final", items: [], outcome: "Reproduction", failedCount: 2, checkedCount: 2, memberId: member.id });
      await db.update(schema.parts).set({ designState: "In Process 1" }).where(eq(schema.parts.id, first.partId));
      expect((await stockWindow(b))!.parts.map((p) => p.partId)).toEqual([first.partId]);
      expect(await actions.takeBatchStock(b, await stamp(b), [{ size: "p300x500", count: 1 }])).toEqual({});
      expect(await lines(b)).toMatchObject([{ open: false }, { open: true, taken: [{ label: "300×500", count: 1 }] }]);
    });

    it("two phones take one sheet", async () => {
      const b = await batchOf(item);
      const s = await stamp(b);
      const both = await Promise.all([1, 2].map(() => actions.takeBatchStock(b, s, [{ size: "f12", count: 1 }])));
      expect(both.filter((r) => !r.error)).toHaveLength(1);
      expect(both.find((r) => r.error)?.error).toBe("Sheet Tester already answered for this batch.");
      expect((await shelf(item)).inStock).toBeCloseTo(1.075, 4);
    });

    it("never cuts a bigger sheet when the piece is gone", async () => {
      const [a, b] = [await batchOf(item), await batchOf(item)];
      expect(await actions.takeBatchStock(a, "", [{ size: "p500x300", count: 1 }])).toEqual({});
      expect(await actions.takeBatchStock(b, "", [{ size: "p300x500", count: 1 }])).toEqual({ error: "Someone took the last 300×500." });
      expect(await actions.takeBatchStock(b, "", [{ size: "f12", count: 3 }])).toHaveProperty("error");
      expect(await shelf(item)).toEqual({ inStock: 2, pieces: [{ size: "f12", count: 2 }] });
      expect(await lines(b)).toEqual([]);
    });

    it("puts an offcut with the pieces of its size, either way round, and never more than was taken", async () => {
      const b = await batchOf(item);
      await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }]);
      expect(await actions.keepBatchOffcut(b, await stamp(b), ["p2000x1500"])).toEqual({ error: "That's more than was taken." });
      await actions.keepBatchOffcut(b, await stamp(b), ["p500x300"]);
      expect((await shelf(item)).pieces).toEqual([{ size: "f12", count: 1 }, { size: "p300x500", count: 2 }]);
    });

    it("says so when the offcut was used already, and changes nothing", async () => {
      const b = await batchOf(item);
      await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }]);
      await actions.keepBatchOffcut(b, await stamp(b), ["p800x400"]);
      const c = await batchOf(item);
      await actions.takeBatchStock(c, "", [{ size: "p800x400", count: 1 }]);
      const before = await shelf(item);
      const [line] = await lines(b);
      expect(await actions.undoBatchStock(b, await stamp(b), line.id)).toEqual({ error: "The 800×400 offcut was already used, so nothing changed." });
      expect(await shelf(item)).toEqual(before);
      expect(await lines(b)).toHaveLength(1);
    });

    it("shares one sheet between two batches and answers the offcut for both", async () => {
      const [a, b] = [await batchOf(item), await batchOf(item)];
      await actions.takeBatchStock(a, "", [{ size: "f12", count: 1 }]);
      const [line] = await lines(a);
      expect((await stockWindow(b))?.sheets).toMatchObject([{ id: line.id, groupId: a, label: "1 × 1000×2000", by: who.name }]);
      expect(await actions.shareBatchStock(b, "", line.id)).toEqual({});
      expect((await shelf(item)).inStock).toBeCloseTo(1.075, 4);
      expect(await lines(b)).toMatchObject([{ shared: true, open: true, sheet: line.id, taken: [{ count: 1 }] }]);
      // The window lays out both batches' parts on it.
      expect((await stockWindow(b))?.parts).toHaveLength(2);
      expect(await actions.keepBatchOffcut(b, await stamp(b), ["p900x900"])).toEqual({});
      expect(await lines(a)).toMatchObject([{ open: false, kept: ["900×900"] }]);
      expect(await lines(b)).toMatchObject([{ open: false }]);
    });

    it("takes a tube and puts its rest back at once", async () => {
      const tube = await itemOf([{ size: "f12", count: 3 }], 3, { category: tubes, specs: { length: "2000" }, name: `Tube ${tag}` });
      const b = await batchOf(tube);
      expect(await stockWindow(b)).toMatchObject({ kind: "length", shelf: [{ label: "2000mm", x: 2000, count: 3 }] });
      expect(await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }], ["m1111"])).toEqual({});
      expect(await shelf(tube)).toEqual({ inStock: 2.5555, pieces: [{ size: "f12", count: 2 }, { size: "m1111", count: 1 }] });
      expect(await lines(b)).toMatchObject([{ open: false, plate: false, kept: ["1111mm"] }]);
      const [line] = await lines(b);
      await actions.undoBatchStock(b, await stamp(b), line.id);
      expect(await shelf(tube)).toEqual({ inStock: 3, pieces: [{ size: "f12", count: 3 }] });
    });

    it("saves 'not from our shelf' as the answer", async () => {
      const b = await batchOf(item);
      expect(await actions.notOurBatchStock(b, "")).toEqual({});
      expect(await lines(b)).toMatchObject([{ answer: "not_ours", open: false }]);
      expect((await shelf(item)).inStock).toBeCloseTo(2.075, 4);
    });

    it("counts what was cut toward the season's need, also once the batch is deleted", async () => {
      await db.update(schema.inventoryItems).set({ seasonNeed: 2 }).where(eq(schema.inventoryItems.id, item));
      const short = async () => {
        const { items } = await usageOf([item]);
        return restockShort(items[0], 0);
      };
      const b = await batchOf(item, "In Process 1");
      await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }]);
      expect(await short()).toBe(0);
      expect((await takenForBatches()).get(item)).toBeCloseTo(1, 4);
      await actions.keepBatchOffcut(b, await stamp(b), ["p1000x500"]);
      expect((await takenForBatches()).get(item)).toBeCloseTo(0.75, 4);
      // Being cut: the tick puts nothing back.
      expect(await actions.deleteGroup(b, true)).toEqual({});
      expect((await takenForBatches()).get(item)).toBeCloseTo(0.75, 4);
      expect(await short()).toBe(0);
    });

    it("keeps the offcut of a batch whose parts all left it, and never puts its cut sheet back", async () => {
      const empty = async () => {
        const b = await batchOf(item, "In Process 1");
        expect(await actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }])).toEqual({});
        await db.delete(schema.groupMembers).where(eq(schema.groupMembers.groupId, b));
        return b;
      };
      const a = await empty();
      expect(await actions.keepBatchOffcut(a, await stamp(a), ["p1000x500"])).toEqual({});
      expect(await lines(a)).toMatchObject([{ open: false, kept: ["1000×500"] }]);
      const { inStock } = await shelf(item);
      const b = await empty();
      await actions.deleteGroup(b, true);
      expect((await shelf(item)).inStock).toBeCloseTo(inStock - 1, 4);
    });

    it("shows a remake at the pieces that failed", async () => {
      const b = await batchOf(item);
      const [{ partId }] = await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.groupId, b));
      await db.update(schema.parts).set({ quantity: 10, doneProcess1: 9, designState: "Reproduction" }).where(eq(schema.parts.id, partId));
      await db.insert(schema.qaChecks).values({ partId, stage: "final", outcome: "Reproduction", items: [], failedCount: 1, checkedCount: 10, memberId: member.id } as never);
      expect((await stockWindow(b))?.parts).toMatchObject([{ quantity: 1 }]);
    });

    it("two batches on one sheet: taking another and keeping its offcut at once both answer", async () => {
      for (let i = 0; i < 6; i++) {
        const it2 = await itemOf([{ size: "f12", count: 4 }], 4);
        const [a, b] = [await batchOf(it2, "In Process 1"), await batchOf(it2, "In Process 1")];
        await actions.takeBatchStock(a, "", [{ size: "f12", count: 1 }]);
        const settled = await Promise.allSettled([actions.takeBatchStock(a, await stamp(a), [{ size: "f12", count: 1 }]), actions.keepBatchOffcut(a, await stamp(a), ["p300x500"]), actions.takeBatchStock(b, "", [{ size: "f12", count: 1 }])]);
        expect(settled.map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
      }
    });

    it("puts the sheet back with a deleted batch nobody started", async () => {
      const [a, b, c] = [await batchOf(item), await batchOf(item), await batchOf(item, "In Process 1")];
      await actions.takeBatchStock(a, "", [{ size: "p300x500", count: 1 }]);
      await actions.deleteGroup(a, true);
      expect((await shelf(item)).pieces).toEqual(start);
      await actions.takeBatchStock(b, "", [{ size: "p300x500", count: 1 }]);
      await actions.deleteGroup(b);
      expect((await shelf(item)).inStock).toBeCloseTo(2, 4);
      await actions.takeBatchStock(c, "", [{ size: "f12", count: 1 }]);
      await actions.deleteGroup(c, true);
      expect((await shelf(item)).inStock).toBeCloseTo(1, 4);
    });
  });
