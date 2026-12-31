import { randomBytes, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const robotModel = vi.fn();
vi.mock("@/lib/model/build", () => ({ robotModel }));
const URL = process.env.TEST_DATABASE_URL;
if (URL) process.env.DATABASE_URL = URL;

const row = (shape: string, n: number) => ({ shape, size: [100, 20, 5], poses: [{ down: [0, 0, -1] as [number, number, number], a: 20, b: 100, h: 5, area: 2000 }], skin: `skin${n}`, mesh: `mesh${n}` });
const hash = () => randomBytes(8).toString("hex");

describe.skipIf(!URL)("part shapes", () => {
  beforeEach(() => robotModel.mockReset());

  it("keeps each shape once, for the projects a member may see, and hands out the meshes asked for", async () => {
    const { db, schema } = await import("@/db");
    const { foundParts, listPartShapes, nextShapesJob, savePartShapes, shapeMeshes } = await import("./partShapes");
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
      const job = await nextShapesJob(robot.id, []);
      expect(job).toMatchObject({ robotId: robot.id, studios: ["url"], keys: ["key"] });
      expect(job!.parts.map((p) => p.shape).sort()).toEqual([plate, bearing].sort());
      // The Old folder's are read too, after the robots in use.
      const asked: string[] = [];
      for (let next = job; next; next = await nextShapesJob(robot.id, asked)) asked.push(next.robotId);
      expect(asked).toContain(old.id);
      expect(asked.indexOf(robot.id)).toBe(0);
      expect((await nextShapesJob(old.id, []))?.robotId).toBe(old.id);
      const of = async (id: string, open: ReadonlySet<string> | null = null) => {
        const { robots, parts, shapes } = await listPartShapes(id === old.id, open);
        const mine = parts.filter((p) => p.robotId === id);
        return { robot: robots.find((r) => r.id === id), parts: mine, shapes: shapes.filter((x) => mine.some((p) => p.shape === x.shape)) };
      };
      expect((await of(robot.id)).robot).toEqual({ id: robot.id, name: "Scan A", shapes: 2, unread: 2 });
      expect((await of(old.id)).robot).toEqual({ id: old.id, name: "Scan old", shapes: 1, unread: 1 });

      expect(await savePartShapes([row(plate, 1), row(bearing, 2), row(hash(), 3), row(plate, 4)], m.id)).toBe(2);
      expect((await nextShapesJob(robot.id, []))?.robotId).not.toBe(robot.id);

      const mine = await of(robot.id);
      expect(mine.robot!.unread).toBe(0);
      expect(mine.parts).toHaveLength(2);
      expect(mine.parts.find((p) => p.id === b.id)).toMatchObject({ itemId: item.id, shape: bearing });
      expect(mine.shapes.find((x) => x.shape === plate)).toEqual({ shape: plate, poses: row(plate, 4).poses, skin: "skin4" });
      expect(await shapeMeshes([plate, hash()])).toEqual([{ shape: plate, mesh: "mesh4" }]);
      const inUse = (await listPartShapes(false, null)).parts.map((p) => p.id);
      expect(inUse).toEqual(expect.arrayContaining([a.id, b.id, twin.id]));
      expect(inUse).not.toContain(gone.id);
      expect(await savePartShapes([row(lost, 7)], m.id)).toBe(1);
      expect((await of(old.id)).parts.map((p) => p.id)).toEqual([gone.id]);
      await db.delete(schema.partShapes).where(eq(schema.partShapes.shape, lost));
      // A project the member hasn't been let into.
      expect(await of(robot.id, new Set([other.id]))).toEqual({ robot: undefined, parts: [], shapes: [] });
      expect(await foundParts([a.id], new Set([other.id]))).toEqual([]);

      // Shapes read by an older reader count as not read.
      await db.update(schema.partShapes).set({ reader: "older" }).where(eq(schema.partShapes.shape, plate));
      expect(await of(other.id)).toMatchObject({ shapes: [], robot: { unread: 1 } });
      expect(await shapeMeshes([plate])).toEqual([]);

      const cards = await foundParts([b.id, a.id], null);
      expect(cards.map((c) => c.id)).toEqual([b.id, a.id]);
      expect(cards[0]).toMatchObject({ name: "Bearing from the shelf", itemId: item.id, place: null, belongs: null });
      expect(cards[1]).toMatchObject({ name: "Plate", itemId: null, system: "Arm", robot: "Scan A", quantity: 2, statusLabel: "In Stock", place: "qa", placeLabel: "Arm QA Drawer", belongs: "Arm Drawer" });
    } finally {
      await db.delete(schema.partShapes).where(inArray(schema.partShapes.shape, [plate, bearing, lost]));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, other.id, old.id]));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
      await db.delete(schema.members).where(eq(schema.members.id, m.id));
    }
  });
});
