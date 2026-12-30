// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Refill orders and the BOM (database): set TEST_DATABASE_URL", () => {});
else
  describe("Refill orders and the BOM (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { amountToOrder } = await import("@/lib/parts/orderAmount");
    const { shelfOfParts } = await import("@/lib/data/inventory");
    const { orderAmount, onOrderElsewhere } = await import("@/lib/cots");

    const tag = randomUUID().slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `refill-${tag}@example.com`, name: "Orderer" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Refill bot ${tag}`, year: 2027 }).returning();
    const [drive, arm] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Drive" }, { robotId: robot.id, name: "Arm" }]).returning();
    const [bearing, spacer] = await db
      .insert(schema.inventoryItems)
      .values([
        { name: `Refill bearing ${tag}`, inStock: 0, seasonNeed: 20 },
        { name: `Shared spacer ${tag}`, inStock: 3 },
      ])
      .returning();
    const ctx = { memberId: member.id, via: "ui" as const };
    const row = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];

    afterAll(async () => {
      await db.delete(schema.parts).where(inArray(schema.parts.inventoryItemId, [bearing.id, spacer.id]));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, [bearing.id, spacer.id]));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("counts a refill already bought for a BOM line released after it", async () => {
      const [refill] = await db
        .insert(schema.parts)
        .values({ systemId: null, robotId: null, isManual: true, displayName: bearing.name, classification: "cots", inventoryItemId: bearing.id, quantity: 20, restock: true, designState: "Released" })
        .returning();
      await applyPartChanges([refill.id], { status: "In Route" }, ctx);
      expect((await row(refill.id)).orderQty).toBe(20);

      const [line] = await db
        .insert(schema.parts)
        .values({ systemId: drive.id, onshapeName: `Bearing ${tag}`, classification: "cots", inventoryItemId: bearing.id, quantity: 4, designState: "Released" })
        .returning();
      const { shelf } = await shelfOfParts([await row(line.id)]);
      const s = shelf.get(line.id)!;
      expect(s).toMatchObject({ covered: 0, coming: 4, onOrderAll: 20, ownOrder: 0 });
      expect(orderAmount({ ...(await row(line.id)), shelf: s })).toBe(0);
      expect(onOrderElsewhere(s)).toBe(20);
      expect(await db.transaction(async (tx) => amountToOrder(tx, await row(line.id)))).toBe(0);
      await applyPartChanges([line.id], { status: "In Route" }, ctx);
      expect((await row(line.id)).orderQty).toBe(0);
    });

    it("buys a shared item's shortfall once when a later card reaches the Order List first", async () => {
      // Shelf 3, two lines need 4 each: 5 must be bought.
      const [a, b] = await db
        .insert(schema.parts)
        .values([
          // A is listed first (its system's name sorts first), so it used to take the units B counted on.
          { systemId: arm.id, onshapeName: `Spacer A ${tag}`, classification: "cots", inventoryItemId: spacer.id, quantity: 4, designState: "Released" },
          { systemId: drive.id, onshapeName: `Spacer B ${tag}`, classification: "cots", inventoryItemId: spacer.id, quantity: 4, designState: "Released" },
        ])
        .returning();
      await applyPartChanges([b.id], { status: "In Order List" }, ctx);
      await applyPartChanges([b.id], { status: "In Route" }, ctx);
      await applyPartChanges([a.id], { status: "In Order List" }, ctx);
      await applyPartChanges([a.id], { status: "In Route" }, ctx);
      const bought = (await row(a.id)).orderQty! + (await row(b.id)).orderQty!;
      expect(bought).toBe(5);
    });
  });
