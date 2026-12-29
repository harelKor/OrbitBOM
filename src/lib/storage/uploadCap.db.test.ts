// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("upload cap (database): set TEST_DATABASE_URL", () => {});
else
  describe("upload cap (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { inArray } = await import("drizzle-orm");
    const { UPLOAD_A_DAY, photoBytes, takeUpload } = await import("./uploadCap");
    const [a, b] = [randomUUID(), randomUUID()];

    afterAll(async () => {
      await db.delete(schema.apiUsage).where(inArray(schema.apiUsage.service, [`upload:${a}`, `upload:${b}`]));
    });

    it("counts a photo at the size its page says, or a usual one", () => {
      expect(photoBytes(300_000)).toBe(300_000);
      for (const odd of [undefined, null, 0, -5, NaN, "9"]) expect(photoBytes(odd)).toBe(512 * 1024);
    });

    it("stops a member at the day's cap, each on their own, also when sent at once", async () => {
      const quarter = UPLOAD_A_DAY / 4;
      const taken = await Promise.all(Array.from({ length: 6 }, () => takeUpload(a, quarter)));
      expect(taken.filter(Boolean)).toHaveLength(4);
      expect(await takeUpload(a, 1)).toBe(false);
      expect(await takeUpload(b, UPLOAD_A_DAY + 1)).toBe(false);
      expect(await takeUpload(b, NaN)).toBe(false);
      expect(await takeUpload(b, 1)).toBe(true);
    });
  });
