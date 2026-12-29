// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Suggest batches' "Make" (Harel, 2026-12-29): each row through Fab's own path, and what changed
// meanwhile left out and named.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ id: "", name: "Suggest Tester" }));
const access = vi.hoisted(() => ({ mine: null as null | { open: Set<string> } }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/mode", () => ({ requireCapability: async () => who, statusChangeDenied: async () => null }));
vi.mock("@/lib/projectAccess", () => ({ myAccess: async () => access.mine }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Suggest batches (database): set TEST_DATABASE_URL", () => {});
else
  describe("Suggest batches (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { makeSuggestedBatches } = await import("@/app/(app)/groups/suggest-actions");
    const { startFabBatch } = await import("@/app/(app)/groups/actions");
    const { fabSuggestData } = await import("@/lib/data/fabSuggest");
    const { partStatusLabel } = await import("@/lib/status");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: who.name, machines: ["laser"] }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Suggest bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    // Its own category: a fresh test database has none of the app's sheet ones.
    const [cat] = await db.insert(schema.inventoryCategories).values({ id: `plates-${tag}`, label: `Plates ${tag}`, group: "consumables", sheet: true }).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: `3mm plate ${tag}`, category: cat.id, inStock: 1.5, specs: { size: "1000x600" }, pieces: [{ size: "f12", count: 1 }, { size: "p500x600", count: 1 }] }).returning();
    const row = { systemId: system.id, material: item.name, inventoryItemId: item.id, quantity: 2, process1: "laser", designState: "Released" };
    const add = async (n: number, more: Partial<typeof schema.parts.$inferInsert> = {}) =>
      (await db.insert(schema.parts).values(Array.from({ length: n }, () => ({ ...row, onshapeName: `Part ${randomUUID().slice(0, 6)}`, ...more }))).returning()).map((p) => p.id);
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, cat.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const ask = (ids: string[], more = {}) => ({ machine: "laser", stock: item.name, ids, into: null, madeBy: null, priority: "normal" as const, ...more });
    const batchOf = async (id: string) =>
      (await db.select({ id: schema.partGroups.id, machine: schema.partGroups.machine, madeBy: schema.partGroups.madeBy, priority: schema.partGroups.priority }).from(schema.groupMembers).innerJoin(schema.partGroups, eq(schema.partGroups.id, schema.groupMembers.groupId)).where(eq(schema.groupMembers.partId, id)))[0];

    it("makes a batch a row, for nobody or for whoever was picked", async () => {
      const [a, b, c] = await add(3);
      expect(await makeSuggestedBatches(robot.id, [ask([a, b]), ask([c], { madeBy: "Noa", priority: "critical" })])).toEqual({ made: 2, added: 0, left: [] });
      expect(await batchOf(a)).toMatchObject({ madeBy: null, priority: "normal", machine: "laser" });
      expect((await batchOf(a)).id).toBe((await batchOf(b)).id);
      expect(await batchOf(c)).toMatchObject({ madeBy: "Noa", priority: "critical" });
    });

    it("leaves out what someone changed meanwhile, says why, and makes the rest", async () => {
      const [ok, taken, moved, other, gone] = await add(5);
      await makeSuggestedBatches(robot.id, [ask([taken])]);
      await db.update(schema.parts).set({ designState: "In Process 1" }).where(eq(schema.parts.id, moved));
      await db.update(schema.parts).set({ material: "Something else" }).where(eq(schema.parts.id, other));
      await db.update(schema.parts).set({ removedFromCadAt: new Date() }).where(eq(schema.parts.id, gone));
      const r = await makeSuggestedBatches(robot.id, [ask([ok, taken, moved, other, gone]), ask([moved])]);
      expect(r).toMatchObject({ made: 1, added: 0 });
      expect(r.left).toEqual([
        { id: taken, why: "Already in a batch" },
        { id: moved, why: "Has moved on" },
        { id: other, why: "Its material changed" },
        { id: gone, why: "Not in the BOM any more" },
        { id: moved, why: "Has moved on" },
      ]);
      expect(await batchOf(ok)).toBeDefined();
      expect(await batchOf(other)).toBeUndefined();
    });

    it("batches parts at their second machine as they are", async () => {
      const [p] = await add(1, { designState: null, doneProcess1: 2, addedProcesses: [{ machine: "cnc", done: 0, qa: false }] });
      const before = (await db.select().from(schema.parts).where(eq(schema.parts.id, p)))[0];
      expect(await makeSuggestedBatches(robot.id, [ask([p], { machine: "cnc" })])).toMatchObject({ made: 1, left: [] });
      const now = (await db.select().from(schema.parts).where(eq(schema.parts.id, p)))[0];
      expect(partStatusLabel(now)).toBe("Released P2");
      expect(now).toEqual(before);
      expect((await batchOf(p)).machine).toBe("cnc");
    });

    it("adds to a batch nobody started, and to no other", async () => {
      const [old, a, b] = await add(3);
      await makeSuggestedBatches(robot.id, [ask([old], { madeBy: "Noa" })]);
      const into = (await batchOf(old)).id;
      expect(await makeSuggestedBatches(robot.id, [ask([a], { into })])).toEqual({ made: 0, added: 1, left: [] });
      expect(await batchOf(a)).toMatchObject({ id: into, madeBy: "Noa" });
      await startFabBatch(into, "Noa");
      expect(await makeSuggestedBatches(robot.id, [ask([b], { into })])).toEqual({ made: 0, added: 0, left: [{ id: b, why: "That batch was started or deleted" }] });
      expect(await batchOf(b)).toBeUndefined();
    });

    it("keeps to the robot and to the projects the member may open", async () => {
      const [p] = await add(1);
      const [robot2] = await db.insert(schema.robots).values({ name: `Other bot ${tag}`, year: 2027 }).returning();
      expect(await makeSuggestedBatches(robot2.id, [ask([p])])).toMatchObject({ made: 0, left: [{ id: p }] });
      access.mine = { open: new Set([robot2.id]) };
      expect(await makeSuggestedBatches(robot.id, [ask([p])])).toHaveProperty("error");
      access.mine = null;
      expect(await batchOf(p)).toBeUndefined();
      await db.delete(schema.robots).where(eq(schema.robots.id, robot2.id));
    });

    it("reads the shelf, the sizes and who has the machine", async () => {
      const [a, typed, batched] = [
        ...(await add(1, { geometry: { shape: { kind: "plate", t: 3, d1: 200, d2: 300 } } as never })),
        ...(await add(1, { material: "6061-T6", inventoryItemId: null, geometry: { shape: { kind: "plate", t: 5, d1: 200, d2: 300 } } as never })),
        ...(await add(1)),
      ];
      await makeSuggestedBatches(robot.id, [ask([batched])]);
      const data = await fabSuggestData(robot.id);
      expect(data.shelf[item.id]).toMatchObject({ kind: "plate", full: 1, rest: 1 });
      expect(data.shelf[item.id].pieces.map((p) => [p.x, p.y, p.count])).toEqual([[600, 1000, 1], [500, 600, 1]]);
      expect(data.parts[a]).toEqual({ size: { w: 300, h: 200 } });
      expect(data.parts[typed].auto?.title).toBe("6061-T6 5mm plate");
      expect(data.parts[batched].taken).toBe(true);
      expect(data.makers).toContainEqual({ name: who.name, machines: ["laser"] });
    });
  });
