import { randomUUID } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const URL = process.env.TEST_DATABASE_URL;
if (URL) process.env.DATABASE_URL = URL;

describe.skipIf(!URL)("kept scans", () => {
  it("keeps what was offered and picked, by whoever scanned, and drops the old ones", async () => {
    const { db, schema } = await import("@/db");
    const { listScans, pickScan, pruneScans, saveScan } = await import("./scans");
    const [me, other] = await db.insert(schema.members).values([1, 2].map((n) => ({ userId: randomUUID(), email: `${randomUUID()}@test.local`, name: `Scan ${n}` }))).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: "44T Gear" }).returning();
    const ids: string[] = [];
    try {
      const scan = { way: "mat" as const, read: { size: [58.4, 58.4], teeth: 44 }, offered: [{ item: item.id, score: 0.3 }], photo: null };
      ids.push(await saveScan(scan, me.id), await saveScan(scan, me.id));
      expect(await pickScan(ids[0], { item: item.id }, other.id)).toBe(false);
      expect(await pickScan(ids[0], { item: item.id }, me.id)).toBe(true);
      const mine = (await listScans()).rows.find((r) => r.id === ids[0]);
      expect(mine).toMatchObject({ by: "Scan 1", way: "mat", read: scan.read, offered: ["44T Gear"], picked: "44T Gear", none: false, photoUrl: null });
      await db.update(schema.scans).set({ createdAt: sql`now() - interval '100 days'` }).where(eq(schema.scans.id, ids[1]));
      expect(await pruneScans()).toBeGreaterThan(0);
      expect((await db.select({ id: schema.scans.id }).from(schema.scans).where(inArray(schema.scans.id, ids))).map((r) => r.id)).toEqual([ids[0]]);
    } finally {
      await db.delete(schema.scans).where(inArray(schema.scans.id, ids));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.members).where(inArray(schema.members.id, [me.id, other.id]));
    }
  });
});
