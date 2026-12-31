// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Retire a prototype (database): set TEST_DATABASE_URL", () => {});
else
  describe("Retire a prototype (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { usageOf } = await import("@/lib/data/inventory");
    const { leftOnShelf } = await import("@/lib/inventory/takePlan");
    const { takeItem, TakeError } = await import("@/lib/inventory/take");
    const { listBomTargets } = await import("@/lib/data/robots");
    const { bringBack, putBackOnShelf, retirePrototype } = await import("./retire");

    const tag = randomUUID().slice(0, 8);
    const category = `test-retire-${tag}`;
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `retire-${tag}@example.com`, name: "Retirer" }).returning();
    await db.insert(schema.inventoryCategories).values({ id: category, label: `Motors ${tag}`, group: "cots" });
    const [protos, robotA] = await db.insert(schema.robots).values([{ name: `Protos ${tag}`, year: 2027, kind: "prototypes" as const }, { name: `Robot ${tag}`, year: 2027 }]).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, [protos.id, robotA.id]));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.category, category));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, category));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    // A prototype with a part on a batch, one waiting for QA, an order not placed, one on its way, and a motor in it.
    async function make() {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Motor ${randomUUID().slice(0, 8)}`, category, inStock: 6 }).returning();
      const [s] = await db.insert(schema.systems).values({ robotId: protos.id, name: `Shooter ${randomUUID().slice(0, 8)}` }).returning();
      const [cut, qa, order, way, motor] = await db
        .insert(schema.parts)
        .values([
          { systemId: s.id, displayName: "Plate", classification: "inhouse" as const, process1: "cnc", quantity: 2, doneProcess1: 1 },
          { systemId: s.id, displayName: "Spacer", classification: "inhouse" as const, process1: "cnc", quantity: 1, doneProcess1: 1 },
          { systemId: s.id, displayName: "Belt", classification: "cots" as const, quantity: 1, designState: "In Order List" },
          { systemId: s.id, displayName: "Wheel", classification: "cots" as const, quantity: 2, designState: "In Route", orderQty: 2 },
          { systemId: s.id, displayName: "Motor", classification: "cots" as const, quantity: 4, designState: "In Stock", inventoryItemId: item.id },
        ])
        .returning();
      const [batch] = await db.insert(schema.partGroups).values({ robotId: protos.id, name: "CNC 31/12", machine: "cnc" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: batch.id, partId: cut.id, keySnapshot: { name: "Plate" } });
      return { s, item, cut, qa, order, way, motor, batch };
    }
    const states = async (systemId: string) => Object.fromEntries((await db.select().from(schema.parts).where(eq(schema.parts.systemId, systemId))).map((p) => [p.displayName, p.designState]));
    const shelf = async (itemId: string) => {
      const { items, usage } = await usageOf([itemId]);
      return { inStock: items[0].inStock, left: leftOnShelf({ inStock: items[0].inStock, usage: usage.get(itemId) }), need: usage.get(itemId)?.need ?? 0 };
    };
    const inBatch = async (id: string) => (await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.groupId, id))).length;
    const history = async (partId: string) => (await db.select().from(schema.cotsOrderHistory).where(eq(schema.cotsOrderHistory.partId, partId))).length;

    it("stops the open work, gives the ticked units back without counting them twice, and Bring back undoes it", async () => {
      const p = await make();
      expect(await shelf(p.item.id)).toEqual({ inStock: 6, left: 2, need: 4 });
      await retirePrototype(p.s.id, [p.motor.id], member);
      expect(await states(p.s.id)).toEqual({ Plate: "Not Started", Spacer: "Not Started", Belt: "Not Started", Wheel: "In Route", Motor: "Not Started" });
      expect(await inBatch(p.batch.id)).toBe(0);
      expect(await shelf(p.item.id)).toEqual({ inStock: 6, left: 6, need: 0 });
      expect((await listBomTargets()).flatMap((r) => r.systems).some((s) => s.id === p.s.id)).toBe(false);

      expect(await bringBack(p.s.id, member)).toMatchObject({ gone: [], kept: 0 });
      expect(await states(p.s.id)).toEqual({ Plate: null, Spacer: null, Belt: "In Order List", Wheel: "In Route", Motor: "In Stock" });
      const [cut] = await db.select().from(schema.parts).where(eq(schema.parts.id, p.cut.id));
      expect(cut.doneProcess1).toBe(1);
      expect(await inBatch(p.batch.id)).toBe(1);
      expect(await shelf(p.item.id)).toEqual({ inStock: 6, left: 2, need: 4 });
      // Nothing was ordered and nothing arrived.
      expect(await history(p.motor.id)).toBe(0);
      const [s] = await db.select().from(schema.systems).where(eq(schema.systems.id, p.s.id));
      expect(s.retired).toBeNull();
    });

    it("keeps holding what wasn't ticked, until it is put back later", async () => {
      const p = await make();
      await retirePrototype(p.s.id, [], member);
      expect(await shelf(p.item.id)).toEqual({ inStock: 6, left: 2, need: 4 });
      await putBackOnShelf(p.s.id, [p.motor.id], member);
      expect(await shelf(p.item.id)).toEqual({ inStock: 6, left: 6, need: 0 });
      await bringBack(p.s.id, member);
      expect((await states(p.s.id)).Motor).toBe("In Stock");
    });

    it("doesn't take units back that someone else has by now", async () => {
      const p = await make();
      await retirePrototype(p.s.id, [p.motor.id], member);
      const [arm] = await db.insert(schema.systems).values({ robotId: robotA.id, name: "Arm" }).returning();
      await takeItem(p.item.id, 5, { kind: "system", id: arm.id }, { memberId: member.id, via: "ui", day: "2026-12-31" });
      expect((await bringBack(p.s.id, member)).gone).toEqual([p.item.name]);
      expect(await states(p.s.id)).toMatchObject({ Motor: "Not Started", Belt: "In Order List" });
      expect((await shelf(p.item.id)).left).toBe(1);
    });

    it("refuses a second Retire, a Take for a retired one, and any other system", async () => {
      const p = await make();
      await retirePrototype(p.s.id, [p.motor.id], member);
      await expect(retirePrototype(p.s.id, [], member)).rejects.toThrow("retired already");
      await expect(takeItem(p.item.id, 1, { kind: "prototype", robotId: protos.id, name: p.s.name }, { memberId: member.id, via: "ui", day: "2026-12-31" })).rejects.toThrow(TakeError);
      const [drive] = await db.insert(schema.systems).values({ robotId: robotA.id, name: "Drive" }).returning();
      await expect(retirePrototype(drive.id, [], member)).rejects.toThrow("Unknown prototype");
    });
  });
