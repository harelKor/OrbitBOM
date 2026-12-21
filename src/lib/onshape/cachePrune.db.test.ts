// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Onshape cache prune (database): set TEST_DATABASE_URL", () => {});
else
  describe("Onshape cache prune (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { inArray } = await import("drizzle-orm");
    const { pruneOnshapeCache } = await import("./cachePrune");

    // A tag of this run's own, so rows other tests keep are left alone.
    const tag = randomUUID();
    const pruned = ["parts-list:", "shape-sigs:", "element-revs:"];
    const kept = ["robot-model:", "cad-draft:", "doc-versions:", "version-name:", "pictures:", "default-workspace:", "metadata:"];
    const old = new Date(Date.now() - 100 * 86_400_000);
    const recent = new Date(Date.now() - 10 * 86_400_000);
    const rows = [...pruned, ...kept].flatMap((p) => [
      { key: `${p}${tag}:old`, payload: {}, fetchedAt: old },
      { key: `${p}${tag}:new`, payload: {}, fetchedAt: recent },
    ]);
    const keys = rows.map((r) => r.key);

    afterAll(async () => {
      await db.delete(schema.onshapeCache).where(inArray(schema.onshapeCache.key, keys));
    });

    it("deletes only old per-revision rows", async () => {
      await db.insert(schema.onshapeCache).values(rows);
      expect(await pruneOnshapeCache()).toBeGreaterThanOrEqual(pruned.length);
      const left = (await db.select({ key: schema.onshapeCache.key }).from(schema.onshapeCache).where(inArray(schema.onshapeCache.key, keys))).map((r) => r.key);
      expect(left.sort()).toEqual(keys.filter((k) => !pruned.some((p) => k === `${p}${tag}:old`)).sort());
    });
  });
