// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Add Manual Part: a picked inventory item becomes the part, bought and linked (Harel, 2026-12-27);
// a typed name stays a part of its own.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/mode", () => ({ requireCapability: async () => ({ id: null }) }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Add Manual Part (database): set TEST_DATABASE_URL", () => {});
else
  describe("Add Manual Part (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { addManualPart } = await import("@/app/(app)/parts-actions");

    const tag = randomUUID().slice(0, 8);
    const category = `test-motors-${tag}`;
    await db.insert(schema.inventoryCategories).values({ id: category, label: `Motors ${tag}`, group: "cots" });
    const links = [{ url: "https://example.com/kraken" }];
    const [item] = await db.insert(schema.inventoryItems).values({ name: `Kraken ${tag}`, category, inStock: 5, price: 200, cotsLinks: links }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Manual bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.inventoryCategories).where(eq(schema.inventoryCategories.id, category));
    });
    const add = (fields: Record<string, string>) => {
      const form = new FormData();
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      return addManualPart(system.id, undefined, form);
    };
    const named = async (name: string) => (await db.select().from(schema.parts).where(eq(schema.parts.displayName, name)))[0];

    it("makes a picked item a bought part linked to it", async () => {
      expect(await add({ name: "krak", itemId: item.id, quantity: "2" })).toEqual({});
      expect(await named(item.name)).toMatchObject({ systemId: system.id, isManual: true, classification: "cots", inventoryItemId: item.id, quantity: 2, cotsLinks: links, unitPrice: 200, material: null });
    });

    it("keeps a typed name as a part of its own", async () => {
      expect(await add({ name: `Bracket ${tag}`, itemId: "", quantity: "1", inventoryItemId: "", material: "PLA", process1: "", process2: "", drawingUrl: "" })).toEqual({});
      expect(await named(`Bracket ${tag}`)).toMatchObject({ inventoryItemId: null, material: "PLA", classification: "inhouse" });
    });

    it("says so when the item is gone", async () => {
      expect((await add({ name: "x", itemId: randomUUID(), quantity: "1" })).error).toMatch(/isn't in the inventory/);
    });
  });
