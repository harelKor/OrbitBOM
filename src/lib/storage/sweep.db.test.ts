// Which uploads a row still holds. Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("upload sweep (database): set TEST_DATABASE_URL", () => {});
else
  describe("upload sweep (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { heldKeys } = await import("./sweep");
    const key = (folder: string) => `${folder}/${randomUUID()}.jpg`;
    const [zonePic, trashedRow, trashedFile, loose] = [key("map/zones"), key("inventory/photos"), key("issues/photos"), key("inventory/photos")];
    const [zone] = await db.insert(schema.inventoryLocations).values({ name: `Sweep test ${randomUUID()}`, imageKey: zonePic }).returning();
    const [trash] = await db
      .insert(schema.deletedRecords)
      .values({ kind: "item", label: "Sweep test", rows: { tables: [{ table: "inventory_items", rows: [{ id: randomUUID(), image_path: trashedRow }] }], links: [] }, fileKeys: [trashedFile] })
      .returning();
    const testPic = key("prototypes/photos");
    const [season] = await db.insert(schema.robots).values({ name: `Sweep test ${randomUUID()}`, year: 2027, kind: "prototypes" }).returning();
    const [proto] = await db.insert(schema.systems).values({ robotId: season.id, name: "Claw" }).returning();
    await db.insert(schema.prototypeTests).values([{ systemId: proto.id, question: "Does it hold?", photoKey: testPic }, { systemId: proto.id, question: "And now?" }]);
    const notePic = key("notes/photos");
    await db.insert(schema.parts).values({ systemId: proto.id, displayName: "Sweep test", note: "Reproduction: bent", notePhoto: notePic });
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, season.id));
      await db.delete(schema.inventoryLocations).where(eq(schema.inventoryLocations.id, zone.id));
      await db.delete(schema.deletedRecords).where(eq(schema.deletedRecords.id, trash.id));
    });

    it("keeps what a row or Recently deleted holds, and only that", async () => {
      expect((await heldKeys([zonePic, trashedRow, trashedFile, testPic, notePic, loose])).sort()).toEqual([zonePic, trashedRow, trashedFile, testPic, notePic].sort());
    });

    it("a prototype's test photos go with it", async () => {
      const { fileKeysFor } = await import("./cleanup");
      expect(await fileKeysFor({ systemId: proto.id })).toEqual([testPic]);
      expect(await fileKeysFor({ robotId: season.id })).toEqual([testPic]);
    });
  });
