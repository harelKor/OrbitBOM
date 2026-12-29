import { randomBytes, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EYE_DIM } from "@/lib/recognize/eye";
import { packLooks } from "@/lib/recognize/looks";
import { MAX_PART_LEARNED } from "@/lib/recognize/parts";

vi.mock("server-only", () => ({}));
const robotModel = vi.fn();
vi.mock("@/lib/model/build", () => ({ robotModel }));
const URL = process.env.TEST_DATABASE_URL;
if (URL) process.env.DATABASE_URL = URL;

const look = (n: number) => packLooks([Float32Array.from({ length: EYE_DIM }, (_, i) => Math.sin(i * n))]);
const hash = () => randomBytes(8).toString("hex");

describe.skipIf(!URL)("part looks", () => {
  beforeEach(() => robotModel.mockReset());

  it("keeps each shape once, for the projects a member may see, and what picks taught it", async () => {
    const { db, schema } = await import("@/db");
    const { foundParts, learnPart, listPartLooks, nextLooksJob, savePartLooks } = await import("./partLooks");
    const [m] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${randomUUID()}@test.local`, name: "Eye" }).returning();
    const [robot, other, old] = await db.insert(schema.robots).values([{ name: "Scan A", year: 2026 }, { name: "Scan B", year: 2026 }, { name: "Scan old", year: 2020, folder: "old" }]).returning();
    const [s, s2, s3] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Arm" }, { robotId: other.id, name: "Climb" }, { robotId: old.id, name: "Gone" }]).returning();
    const [item] = await db.insert(schema.inventoryItems).values({ name: "Bearing from the shelf" }).returning();
    const [plate, bearing, lost] = [hash(), hash(), hash()];
    const base = { sourceDid: "d", sourceEid: "e", quantity: 2 };
    const [a, b, twin, gone] = await db
      .insert(schema.parts)
      .values([
        { ...base, systemId: s.id, displayName: "Plate", classification: "inhouse", process1: "laser", designState: "In Stock", keptIn: "qa", onshapePartId: "P1", thumbnailRev: `h${plate}` },
        { ...base, systemId: s.id, displayName: "Bearing in CAD", classification: "cots", inventoryItemId: item.id, onshapePartId: "P2", thumbnailRev: `g${bearing}` },
        { ...base, systemId: s2.id, displayName: "Same plate", classification: "inhouse", onshapePartId: "P1", thumbnailRev: `g${plate}` },
        { ...base, systemId: s3.id, displayName: "Old plate", classification: "inhouse", onshapePartId: "P1", thumbnailRev: `h${lost}` },
      ])
      .returning();
    try {
      // To read: the robot asked for first, each shape once, only what its 3D model holds.
      const { partKey } = await import("@/lib/model/assembly");
      robotModel.mockImplementation(async (id: string) => (id === robot.id || id === old.id ? { studios: ["url"], keys: ["key"], placements: [{ k: partKey("d", "e", "P1"), s: 0 }, { k: partKey("d", "e", "P2"), s: 0 }] } : null));
      const job = await nextLooksJob(robot.id, []);
      expect(job).toMatchObject({ robotId: robot.id, studios: ["url"], keys: ["key"] });
      expect(job!.parts.map((p) => p.shape).sort()).toEqual([plate, bearing].sort());
      // The Old folder's are read too, after the robots in use.
      const asked: string[] = [];
      for (let next = job; next; next = await nextLooksJob(robot.id, asked)) asked.push(next.robotId);
      expect(asked).toContain(old.id);
      expect(asked.indexOf(robot.id)).toBe(0);
      expect((await nextLooksJob(old.id, []))?.robotId).toBe(old.id);
      const of = async (id: string, open: ReadonlySet<string> | null = null) => {
        const { robots, parts, shapes } = await listPartLooks(id === old.id, open);
        const mine = parts.filter((p) => p.robotId === id);
        return { robot: robots.find((r) => r.id === id), parts: mine, shapes: shapes.filter((x) => mine.some((p) => p.shape === x.shape)) };
      };
      expect((await of(robot.id)).robot).toEqual({ id: robot.id, name: "Scan A", shapes: 2, unread: 2 });
      expect((await of(old.id)).robot).toEqual({ id: old.id, name: "Scan old", shapes: 1, unread: 1 });

      const row = (shape: string, n: number) => ({ shape, looks: look(n), size: [100, 20, 5] });
      expect(await savePartLooks([row(plate, 1), row(bearing, 2), row(hash(), 3), row(plate, 4)], m.id)).toBe(2);
      expect((await nextLooksJob(robot.id, []))?.robotId).not.toBe(robot.id);

      const mine = await of(robot.id);
      expect(mine.robot!.unread).toBe(0);
      expect(mine.parts).toHaveLength(2);
      expect(mine.parts.find((p) => p.id === b.id)).toMatchObject({ itemId: item.id, shape: bearing });
      expect(mine.shapes.find((x) => x.shape === plate)).toMatchObject({ looks: look(4), size: [100, 20, 5], learned: [] });
      const inUse = (await listPartLooks(false, null)).parts.map((p) => p.id);
      expect(inUse).toEqual(expect.arrayContaining([a.id, b.id, twin.id]));
      expect(inUse).not.toContain(gone.id);
      expect(await savePartLooks([row(lost, 7)], m.id)).toBe(1);
      expect((await of(old.id)).parts.map((p) => p.id)).toEqual([gone.id]);
      await db.delete(schema.partLooks).where(eq(schema.partLooks.shape, lost));
      // A project the member hasn't been let into.
      expect(await of(robot.id, new Set([other.id]))).toEqual({ robot: undefined, parts: [], shapes: [] });
      expect(await learnPart(a.id, look(9), new Set([other.id]))).toBe(false);
      expect(await foundParts([a.id], new Set([other.id]))).toEqual([]);

      // Picks: the newest few, shared by every part of the shape, and kept when it's read again.
      for (let i = 0; i < MAX_PART_LEARNED + 2; i++) expect(await learnPart(a.id, look(i + 1), null)).toBe(true);
      expect(await learnPart(gone.id, look(1), null)).toBe(false);
      await savePartLooks([row(plate, 5)], m.id);
      const taught = (await of(other.id)).shapes[0];
      expect(taught.learned).toHaveLength(MAX_PART_LEARNED);
      expect(taught.learned[0]).toBe(look(MAX_PART_LEARNED + 2));
      expect(taught.looks).toBe(look(5));
      // Looks of another eye count as not read.
      await db.update(schema.partLooks).set({ eye: "older" }).where(eq(schema.partLooks.shape, plate));
      expect(await of(other.id)).toMatchObject({ shapes: [], robot: { unread: 1 } });
      await savePartLooks([row(plate, 6)], m.id);
      expect((await of(other.id)).shapes[0].learned).toEqual([]);

      const cards = await foundParts([b.id, a.id], null);
      expect(cards.map((c) => c.id)).toEqual([b.id, a.id]);
      expect(cards[0]).toMatchObject({ name: "Bearing from the shelf", itemId: item.id, place: null, belongs: null });
      expect(cards[1]).toMatchObject({ name: "Plate", itemId: null, system: "Arm", robot: "Scan A", quantity: 2, statusLabel: "In Stock", place: "qa", placeLabel: "Arm QA Drawer", belongs: "Arm Drawer" });
    } finally {
      await db.delete(schema.partLooks).where(inArray(schema.partLooks.shape, [plate, bearing, lost]));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, other.id, old.id]));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.members).where(eq(schema.members.id, m.id));
    }
  });
});
