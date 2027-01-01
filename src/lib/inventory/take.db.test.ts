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
    const { countShelf, TakeAsk, takeItem, TakeError } = await import("./take");
    const { leftOnShelf } = await import("./takePlan");
    const { undoTaken } = await import("./lends");
    const { undoBatch } = await import("@/lib/actions/revert");
    const { usageOf } = await import("@/lib/data/inventory");
    const { placeSticker, scanSticker } = await import("@/lib/stickers/stickers");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const category = `test-take-${tag}`;
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Taker" }).returning();
    await db.insert(schema.inventoryCategories).values({ id: category, label: `Motors ${tag}`, group: "cots" });
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Take motor ${tag}`, category, inStock: 20 }).returning();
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
      expect(await stock()).toBe(20); // held by the system, still counted
    });

    it("fills the BOM's own line instead of adding another", async () => {
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Shooter" }).returning();
      await db.insert(schema.parts).values({ systemId: s.id, displayName: "Motor", classification: "cots", inventoryItemId: item.id, quantity: 2 });
      expect(await takeItem(item.id, 1, { kind: "system", id: s.id }, ctx)).toMatchObject({ counted: 1, waits: { taken: 1, of: 2 } });
      expect(await lines(s.id)).toMatchObject([{ quantity: 2, takenQty: 1, designState: null }]);
      await takeItem(item.id, 1, { kind: "system", id: s.id }, ctx);
      expect(await lines(s.id)).toMatchObject([{ quantity: 2, takenQty: 2, designState: "In Stock" }]);
    });

    it("takes 8 in two goes of 4: one line, 8 off the shelf, and Undo gives the last 4 back", async () => {
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Wrist" }).returning();
      const [other] = await db.insert(schema.inventoryItems).values({ name: `Take bearing ${tag}`, category, inStock: 10 }).returning();
      const [p] = await db.insert(schema.parts).values({ systemId: s.id, displayName: "Bearing", classification: "cots", inventoryItemId: other.id, quantity: 8, designState: "Released" }).returning();
      const row = async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, p.id)))[0];
      const left = async () => {
        const { items, usage } = await usageOf([other.id]);
        return leftOnShelf({ inStock: items[0].inStock, usage: usage.get(other.id) });
      };
      const to = { kind: "system" as const, id: s.id };
      await takeItem(other.id, 4, to, ctx);
      expect(await row()).toMatchObject({ takenQty: 4, designState: "Released" });
      expect(await left()).toBe(6);
      const { undo } = await takeItem(other.id, 4, to, ctx);
      expect(await row()).toMatchObject({ takenQty: 8, designState: "In Stock", quantity: 8 });
      expect(await left()).toBe(2);
      await undoBatch(undo!.batchId, member.id);
      expect(await row()).toMatchObject({ takenQty: 4, designState: "Released" });
      expect(await left()).toBe(6);

      // A stocktake counts the drawer (Harel, 2026-12-29): 6 in it and 4 with the Wrist is 10.
      const count = async (n: number) => {
        await db.transaction((tx) => countShelf(tx, other.id, n, { memberId: member.id, via: "ui", cats: [] }));
        const { items, usage } = await usageOf([other.id]);
        return { stock: items[0].inStock, need: usage.get(other.id)!.need };
      };
      expect(await count(6)).toEqual({ stock: 10, need: 8 });
      expect(await count(3)).toEqual({ stock: 7, need: 8 });
      await db.delete(schema.systems).where(eq(schema.systems.id, s.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, other.id));
    });

    it("counts a drawer that still has a system's units in it, plain and in conditions", async () => {
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Hood" }).returning();
      const [fresh, used] = await db.insert(schema.inventoryConditions).values([{ label: `New ${tag}`, color: "emerald", isNew: false }, { label: `Used ${tag}`, color: "amber" }]).returning();
      const [plain, both] = await db
        .insert(schema.inventoryItems)
        .values([
          { name: `Count bearing ${tag}`, category, inStock: 4 },
          { name: `Count motor ${tag}`, category, inStock: 9, variants: [{ id: randomUUID(), conditionId: fresh.id, count: 6, note: null }, { id: randomUUID(), conditionId: used.id, count: 3, note: null }] },
        ])
        .returning();
      const cad = { systemId: s.id, displayName: "Bearing", classification: "cots" as const, quantity: 4, designState: "In Stock" };
      const [p, q] = await db.insert(schema.parts).values([{ ...cad, inventoryItemId: plain.id }, { ...cad, inventoryItemId: both.id, inRobot: 4 }]).returning();
      const count = async (id: string, n: number, told: Parameters<typeof countShelf>[4] = {}) => {
        await db.transaction((tx) => countShelf(tx, id, n, { memberId: member.id, via: "ui" }, told));
        return (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, id)))[0].inStock;
      };
      // Arrived, nobody took them: 4 in the drawer are 4. Said to be with the Hood: 8.
      expect(await count(plain.id, 4)).toBe(4);
      expect(await count(plain.id, 4, { answer: { [`${p.id}:here`]: false } })).toBe(8);
      // Taken since: 4 in the drawer and 4 with the Hood.
      await db.update(schema.parts).set({ takenQty: 4 }).where(eq(schema.parts.id, p.id));
      expect(await count(plain.id, 4)).toBe(8);
      // In the robot, and counted a condition at a time: added once.
      const [n, u] = both.variants as { id: string }[];
      expect(await count(both.id, 5, { variantId: u.id })).toBe(11);
      expect(await count(both.id, 1, { variantId: n.id })).toBe(10);
      expect(await count(both.id, 1, { variantId: n.id, answer: { [`${q.id}:away`]: true } })).toBe(6);
      await db.delete(schema.systems).where(eq(schema.systems.id, s.id));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, [plain.id, both.id]));
      await db.delete(schema.inventoryConditions).where(inArray(schema.inventoryConditions.id, [fresh.id, used.id]));
    });

    it("We're out: the count goes to what systems have, and what's missing is ordered once", async () => {
      const { runOut } = await import("./out");
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Out" }).returning();
      const [glue] = await db.insert(schema.inventoryItems).values({ name: `Glue ${tag}`, category, inStock: 7 }).returning();
      await db.insert(schema.parts).values({ systemId: s.id, displayName: "Glue", classification: "cots", quantity: 2, designState: "In Stock", inventoryItemId: glue.id });
      const out = await runOut(glue.id, { memberId: member.id, via: "ui" });
      expect(out).toMatchObject({ made: true });
      expect(out!.quantity).toBeGreaterThanOrEqual(1);
      expect((await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, glue.id)))[0].inStock).toBe(2);
      const cards = () => db.select().from(schema.parts).where(and(eq(schema.parts.inventoryItemId, glue.id), eq(schema.parts.restock, true)));
      const before = await cards();
      expect(before).toHaveLength(1);
      // Pressed again by someone else: still one order.
      expect(await runOut(glue.id, { memberId: member.id, via: "ui" })).toMatchObject({ made: false });
      expect((await cards()).map((c) => c.quantity)).toEqual(before.map((c) => c.quantity));
      await db.delete(schema.parts).where(eq(schema.parts.inventoryItemId, glue.id));
      await db.delete(schema.systems).where(eq(schema.systems.id, s.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, glue.id));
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
      expect(await stock()).toBe(16);
      const lends = await db.select().from(schema.lends).where(inArray(schema.lends.team, [team, `Open day ${tag}`]));
      expect(lends.map((l) => l.kind).sort()).toEqual(["team", "use"]);
      await takeItem(item.id, 1, { kind: "lend", id: lends[0].id }, ctx);
      expect(await stock()).toBe(15);
    });

    it("refuses more than the count, and what systems hold", async () => {
      await expect(takeItem(item.id, 50, { kind: "system", id: system.id }, ctx)).rejects.toThrow(/only 15/);
      // 3 with Intake, 2 with Shooter, 2 with Roller: 8 of the 15 are on the shelf.
      await expect(takeItem(item.id, 9, { kind: "system", id: system.id }, ctx)).rejects.toThrow(/Only 8/);
      await expect(takeItem(item.id, 9, { kind: "team", name: team }, ctx)).rejects.toThrow(/Only 8/);
      expect(await stock()).toBe(15);
    });

    it("asks when the units may be the ones that arrived for the system", async () => {
      const [s] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Climber" }).returning();
      const cad = { systemId: s.id, displayName: "Motor", classification: "cots" as const, inventoryItemId: item.id, quantity: 4, designState: "In Stock" };
      await db.insert(schema.parts).values(cad);
      const need = async () => (await usageOf([item.id])).usage.get(item.id)?.need;
      const before = await need();
      const to = { kind: "system" as const, id: s.id };
      const ask = await takeItem(item.id, 4, to, ctx).catch((e) => e);
      expect(ask).toBeInstanceOf(TakeAsk);
      expect(ask.ask).toEqual({ place: "Climber", already: 4, more: true });
      expect(await takeItem(item.id, 4, to, ctx, "same")).toMatchObject({ already: 4, undo: { batchId: expect.any(String) } });
      // The line stays one, and remembers they left the drawer.
      expect(await lines(s.id)).toMatchObject([{ quantity: 4, takenQty: 4 }]);
      expect(await takeItem(item.id, 4, to, ctx, "same")).toMatchObject({ already: 4, undo: null });
      expect(await need()).toBe(before);
      // 4 left on the shelf: 2 more on top fit, then Undo takes just those back.
      const { undo } = await takeItem(item.id, 2, to, ctx, "extra");
      expect(await lines(s.id)).toHaveLength(2);
      expect((await undoBatch(undo!.batchId, member.id)).batchId).toBeTruthy();
      expect(await lines(s.id)).toHaveLength(1);
      expect(await need()).toBe(before);
      await db.delete(schema.systems).where(eq(schema.systems.id, s.id));
    });

    it("lets only one of two phones take the last ones", async () => {
      const both = await Promise.allSettled([takeItem(item.id, 6, { kind: "team", name: team }, ctx), takeItem(item.id, 6, { kind: "system", id: system.id }, ctx)]);
      expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
      const won = both.find((r) => r.status === "fulfilled")!.value.undo!;
      if (won.lendId) expect(await undoTaken(won.lendId, won.batchId, ctx)).toBe(true);
      else await undoBatch(won.batchId, member.id);
      expect(await stock()).toBe(15);
      expect(await lines(system.id)).toMatchObject([{ quantity: 3 }]);
    });

    it("undoes one Take on a lend that had more, once, and not after it came back", async () => {
      const row = async () => (await db.select().from(schema.lendItems).innerJoin(schema.lends, eq(schema.lends.id, schema.lendItems.lendId)).where(eq(schema.lends.team, team)))[0].lend_items;
      const had = (await row()).count;
      const { undo } = await takeItem(item.id, 2, { kind: "team", name: team }, ctx);
      expect((await row()).count).toBe(had + 2);
      expect(await undoTaken(undo!.lendId!, undo!.batchId, ctx)).toBe(true);
      expect((await row()).count).toBe(had);
      expect(await stock()).toBe(15);
      const alone = await takeItem(item.id, 1, { kind: "project", name: `Cart ${tag}` }, ctx);
      expect(await undoTaken(alone.undo!.lendId!, alone.undo!.batchId, ctx)).toBe(true);
      expect(await undoTaken(alone.undo!.lendId!, alone.undo!.batchId, ctx)).toBe(false);
      expect(await db.select().from(schema.lends).where(eq(schema.lends.team, `Cart ${tag}`))).toEqual([]);
      expect(await stock()).toBe(15);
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
