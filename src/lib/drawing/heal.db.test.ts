// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A drawing whose part only moved in its Part Studio is current again; one whose part changed isn't.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import type { Body, V3 } from "./brep";
import { pocketPlate } from "./fixtures/pocketPlate";
import { moveBody, movedBody } from "./moved";
import { READER, readPart } from "./read";

vi.mock("server-only", () => ({}));
const bodies = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./bodyStore", async () => {
  const { packBody } = await import("./bodyPack");
  return { loadBody: async (id: string) => (bodies.has(id) ? packBody(bodies.get(id) as Body) : null), saveBody: async (id: string, b: Body) => void bodies.set(id, b) };
});
// redrawAtLock reads R2 and the kept 3D model: here, what a test puts in `meshes`.
const meshes = vi.hoisted(() => new Map<string, unknown>());
vi.mock("./partMesh", async (orig) => ({ ...(await orig<object>()), keptMeshes: async (_: string, rows: { id: string }[]) => new Map(rows.flatMap((r) => (meshes.has(r.id) ? [[r.id, meshes.get(r.id)]] : []))) }));
vi.mock("@/lib/storage/r2", async (orig) => ({ ...(await orig<object>()), storageConfigured: () => true }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("drawings put right (database): set TEST_DATABASE_URL", () => {});
else
  describe("drawings put right (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { healDrawing } = await import("./heal");
    const { meshRev } = await import("@/lib/model/meshRev");
    const [robot] = await db.insert(schema.robots).values({ name: `Heal bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    afterAll(() => db.delete(schema.robots).where(eq(schema.robots.id, robot.id)).then(() => {}));

    const { body, mesh } = pocketPlate();
    const t: V3 = [20, 0, -5];
    const there = { ...mesh, partId: "p", positions: Float32Array.from(mesh.positions, (x, i) => x + t[i % 3] / 1000) };
    async function healed(drawnFrom: Body, over: { kept?: Body; rev?: string; reader?: number; edits?: DrawingEdits; mesh?: false } = {}) {
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "plate", classification: "inhouse", quantity: 1, thumbnailRev: await meshRev([there]) }).returning();
      bodies.set(part.id, over.kept ?? drawnFrom);
      const [drawing] = await db.insert(schema.partDrawings).values({ partId: part.id, rev: over.rev ?? "g0", part: { ...readPart(drawnFrom)!, reader: over.reader ?? READER }, edits: over.edits ?? { checks: ["tolerances"] } }).returning();
      const result = await healDrawing({ part, drawing }, over.mesh === false ? null : there);
      const [now] = await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, part.id));
      return { result, now, thumb: part.thumbnailRev };
    }

    it("takes the new name of a part that only moved, ticks and all", async () => {
      const { result, now, thumb } = await healed(body);
      expect([result, now.rev, now.edits.checks]).toEqual(["current", thumb, ["tolerances"]]);
      // Its kept geometry went with it.
      const off = movedBody(moveBody(body, t), bodies.get(now.partId) as Body)!;
      expect(Math.hypot(...off)).toBeLessThan(0.001);
    });
    it("leaves one whose shape changed out of date", async () => {
      const wider: Body = { ...body, edges: body.edges.map((e) => e.map(([x, y, z]): V3 => [x * 1.01, y, z])) };
      const { result, now } = await healed(wider);
      expect([result, now.rev]).toEqual(["changed", "g0"]);
    });
    const long: Body = { ...body, edges: body.edges.map((e) => e.map(([x, y, z]): V3 => [x === 100 ? 110 : x, y, z])) };
    it("leaves a drawing alone when the geometry kept beside it is a version behind", async () => {
      const own = await meshRev([there]);
      const { result, now } = await healed(long, { kept: body, rev: own, reader: 1, mesh: false });
      expect([result, now.part.reader, now.part.kind === "plate" && now.part.front.w]).toEqual(["unsure", 1, 110]);
      // The kept geometry only moved, but it isn't what the drawing shows.
      const behind = await healed(long, { kept: body });
      expect([behind.result, behind.now.rev]).toEqual(["changed", "g0"]);
      // From its own geometry it is read again.
      const again = await healed(body, { rev: own, reader: 1, mesh: false });
      expect([again.result, again.now.part.reader]).toEqual(["current", READER]);
    });
    it("draws a drawing again at its part's new fab lock from the geometry kept, when that is the new shape", async () => {
      const { redrawAtLock } = await import("./heal");
      const here = { ...mesh, partId: "p" };
      const [part] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "plate", classification: "inhouse", quantity: 1, thumbnailRev: await meshRev([here]) }).returning();
      await db.insert(schema.partDrawings).values({ partId: part.id, rev: "g0", part: { ...readPart(long)!, reader: READER }, edits: { checks: ["tolerances"] } });
      // Nothing kept of the new shape: left as it is.
      expect(await redrawAtLock(part.id, null)).toBe("unsure");
      bodies.set(part.id, body);
      meshes.set(part.id, here);
      expect(await redrawAtLock(part.id, null)).toBe("current");
      const [now] = await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, part.id));
      expect([now.rev, now.part.kind === "plate" && now.part.front.w, now.edits.checks]).toEqual([part.thumbnailRev, 100, undefined]);
    });
    it("says when only an added picture is left to draw again", async () => {
      const extra = [{ key: "addp", dir: [1, 1, 1] as V3, right: [1, -1, 0] as V3, pic: { w: 1, h: 1, rev: "g-1" } }];
      const { result, now, thumb } = await healed(body, { edits: { extra } });
      expect([result, now.rev]).toEqual(["views", `${thumb}~`]);
    });
  });
