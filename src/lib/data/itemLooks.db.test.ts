import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { EYE_DIM } from "@/lib/recognize/eye";
import { MAX_LEARNED, packLooks } from "@/lib/recognize/looks";

vi.mock("server-only", () => ({}));
const URL = process.env.TEST_DATABASE_URL;
if (URL) process.env.DATABASE_URL = URL;

const look = (n: number) => packLooks([Float32Array.from({ length: EYE_DIM }, (_, i) => Math.sin(i * n))]);

describe.skipIf(!URL)("item looks", () => {
  it("keeps one picture an item and the newest scans, and goes with its item", async () => {
    const { db, schema } = await import("@/db");
    const { learnLooks, listItemLooks, savePictureLooks } = await import("./itemLooks");
    const [m] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${randomUUID()}@test.local`, name: "Eye" }).returning();
    const [a, b] = await db.insert(schema.inventoryItems).values([{ name: "Wheel" }, { name: "Motor" }]).returning();
    try {
      expect(await savePictureLooks([{ itemId: a.id, picture: "one", looks: look(1) }, { itemId: randomUUID(), picture: "x", looks: look(2) }], m.id)).toBe(1);
      await savePictureLooks([{ itemId: a.id, picture: "two", looks: look(3) }], m.id);
      for (let i = 0; i < MAX_LEARNED + 3; i++) expect(await learnLooks(b.id, look(i + 1), m.id)).toBe(true);
      expect(await learnLooks(randomUUID(), look(1), m.id)).toBe(false);
      const all = await listItemLooks();
      expect(all.find((r) => r.itemId === a.id)).toMatchObject({ picture: "two", looks: look(3), learned: [] });
      const motor = all.find((r) => r.itemId === b.id)!;
      expect(motor.learned).toHaveLength(MAX_LEARNED);
      expect(motor.learned[0]).toBe(look(MAX_LEARNED + 3));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, a.id));
      expect((await listItemLooks()).some((r) => r.itemId === a.id)).toBe(false);
    } finally {
      await db.delete(schema.inventoryItems).where(inArray(schema.inventoryItems.id, [a.id, b.id]));
      await db.delete(schema.members).where(eq(schema.members.id, m.id));
    }
  });
});
