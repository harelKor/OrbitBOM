// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A factory pack: its zip, "Sent?", new parts in a pack of their own, and what came.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ id: "", name: "Pack Tester" }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/mode", () => ({ requireCapability: async () => who, statusChangeDenied: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("A factory pack that was sent (database): set TEST_DATABASE_URL", () => {});
else
  describe("A factory pack that was sent (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { computeStatus } = await import("@/lib/status");
    const { autoPackByMaterial } = await import("./autoPack");
    const { packViews, savePackZip } = await import("./packStore");
    const { markPackSent, packCame, packDownloaded } = await import("@/app/(app)/groups/actions");

    const tag = randomUUID().slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}@t.org`, name: who.name }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Pack bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const newPart = async (name: string, quantity: number) =>
      (await db.insert(schema.parts).values({ systemId: system.id, onshapeName: name, material: "6mm", quantity, process1: "zivudim", designState: "Released", shapeSig: "s1" }).returning())[0].id;
    const read = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const packOf = async (id: string) => (await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.partId, id)))[0]?.groupId;
    const file = (partId: string, quantity: number) => ({ partId, name: partId, quantity, total: quantity, version: "V70", shapeSig: "s1" });
    const view = async (id: string) => (await packViews([id])).get(id)!;

    it("takes no new parts once downloaded, and is ticked part by part", async () => {
      const [a, b] = [await newPart("A", 10), await newPart("B", 2)];
      await autoPackByMaterial(robot.id, "zivudim");
      const pack = (await packOf(a))!;
      expect(await packOf(b)).toBe(pack);
      await savePackZip(pack, [file(a, 10), file(b, 2)], [a, b]);
      const c = await newPart("C", 1);
      await autoPackByMaterial(robot.id, "zivudim");
      expect(await packOf(c)).toBeDefined();
      expect(await packOf(c)).not.toBe(pack);

      const { ask } = await packDownloaded(pack);
      expect(ask?.parts).toBe(2);
      expect(await markPackSent(pack, "another zip")).toHaveProperty("error");
      expect(await markPackSent(pack, ask!.at)).toEqual({});
      expect(computeStatus(await read(a))).toBe("In Factory");
      expect(computeStatus(await read(c))).toBe("Released");

      const { stamp } = await view(pack);
      expect(await packCame(pack, stamp, [[a, 8], [b, 2]])).toEqual({});
      expect(await packCame(pack, stamp, [[a, 2]])).toHaveProperty("error"); // the other phone's page is older
      expect(computeStatus(await read(a))).toBe("In Factory");
      expect(computeStatus(await read(b))).toBe("Ready for QA");
      await db.update(schema.parts).set({ shapeSig: "s2" }).where(eq(schema.parts.id, a));
      expect((await view(pack)).lines).toMatchObject([{ partId: a, came: 8, there: true, changed: { shape: true } }, { partId: b, came: 2, there: false, changed: null }]);
    });

    it("a part packed while the zip was being made goes to the next pack", async () => {
      const d = await newPart("D", 1);
      await autoPackByMaterial(robot.id, "zivudim");
      const pack = (await packOf(d))!;
      const e = await newPart("E", 1);
      await autoPackByMaterial(robot.id, "zivudim");
      expect(await packOf(e)).toBe(pack);
      const built = (await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.groupId, pack))).map((m) => m.partId).filter((id) => id !== e);
      await savePackZip(pack, [file(d, 1)], built);
      expect(await packOf(e)).toBeUndefined();
    });
  });
