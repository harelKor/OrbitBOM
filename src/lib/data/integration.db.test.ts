// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { CheckResults } from "@/lib/check/types";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("integration numbers (database): set TEST_DATABASE_URL", () => {});
else
  describe("integration numbers (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { loadRobotNumbers, loadReleaseNumbers } = await import("./integration");
    const { numbersOf } = await import("@/lib/reviews/integration");
    const { modelSig } = await import("@/lib/check/sig");
    const { createRobotVersion } = await import("@/lib/versions/robotVersions");
    const { SAME_SHAPE } = await import("@/lib/versions/detect");

    const hex = () => randomUUID().replace(/-/g, "").slice(0, 24);
    const [did, v1, v2, eid] = [hex(), hex(), hex(), hex()];
    const asm = `https://cad.onshape.com/documents/${did}/w/${hex()}/e/${eid}`;
    const u = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId: u, email: `${u}@t.org`, name: "Dana" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Board bot", year: 2027 }).returning();
    const [arm, bumpers, intake] = await db
      .insert(schema.systems)
      .values([
        { robotId: robot.id, name: "Arm", assemblyUrl: asm, modelRef: { wvm: "v" as const, wvmid: v1 } },
        { robotId: robot.id, name: "Bumpers" },
        { robotId: robot.id, name: "Intake", assemblyUrl: asm.replace(eid, hex()), modelRef: { wvm: "v" as const, wvmid: v2 } },
      ])
      .returning();
    const cacheKey = `robot-model:${robot.id}`;
    afterAll(async () => {
      await db.delete(schema.onshapeCache).where(eq(schema.onshapeCache.key, cacheKey));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const built = { rev: "1", builtAt: new Date().toISOString(), studios: ["a.glb"], placements: [{ s: 0, k: `${did}:${eid}:JHD`, t, g: 0 }] };
    const minutes = (n: number) => new Date(Date.now() + n * 60_000);

    it("a robot nobody touched: no check, nothing updated, no integration", async () => {
      expect(await loadRobotNumbers(randomUUID())).toBeNull();
      const n = (await loadRobotNumbers(robot.id))!;
      expect(n).toMatchObject({ totalKg: null, check: null, last: null, base: null, next: 1, robotOpen: 0 });
      expect(n.systems.map((s) => [s.name, s.linked, s.updated, s.ref?.wvmid ?? null])).toEqual([["Arm", true, null, v1], ["Bumpers", false, null, null], ["Intake", true, null, v2]]);
    });

    it("takes the newer of Update CAD and Update BOM, and leaves out a version no part changed in", async () => {
      await db.insert(schema.systemVersions).values([
        { systemId: arm.id, state: "committed", seq: 1, committedAt: minutes(-90), committedBy: member.id },
        { systemId: arm.id, state: "committed", seq: 2, name: SAME_SHAPE, committedAt: minutes(-5) },
        { systemId: intake.id, state: "committed", seq: 1, committedAt: minutes(-40), committedBy: member.id },
      ]);
      await db.insert(schema.cadUpdates).values([
        { systemId: arm.id, model: "final", did, microversion: v1, onshapeVersionId: v1, label: "V1 v1", memberId: member.id, createdAt: minutes(-60) },
        { systemId: intake.id, model: "final", did, microversion: v1, onshapeVersionId: v2, label: "V0 v1", memberId: member.id, createdAt: minutes(-50) },
        { systemId: intake.id, model: "basepart", did, microversion: v1, onshapeVersionId: v2, label: "base", createdAt: minutes(-1) },
      ]);
      const by = new Map((await loadRobotNumbers(robot.id))!.systems.map((s) => [s.name, s.updated]));
      expect(by.get("Arm")).toMatchObject({ label: "V1 v1", by: "Dana" });
      expect(Math.round((Date.now() - Date.parse(by.get("Intake")!.at)) / 60_000)).toBe(40);
    });

    it("reads the newest check, and says when the 3D model or a system's CAD moved since", async () => {
      await db.update(schema.robots).set({ checkLimits: { weightKg: 50, budgets: { [arm.id]: 5 }, exclude: [bumpers.id] } }).where(eq(schema.robots.id, robot.id));
      await db.insert(schema.onshapeCache).values({ key: cacheKey, payload: { built } });
      const sig = modelSig({ studios: [], keys: built.studios, placements: built.placements });
      const results = { weight: { totalG: 48210, bySystem: [{ systemId: arm.id, g: 5204 }], parts: [] }, envelope: { lengthMm: 700, widthMm: 650, heightMm: 900, perimeterMm: 2700, hull: [[0, 0]], out: [] } } as unknown as CheckResults;
      await db.insert(schema.designChecks).values({ robotId: robot.id, model: "final", sig, results, ranBy: member.id, createdAt: minutes(-10) });
      const n = (await loadRobotNumbers(robot.id))!;
      expect(n).toMatchObject({ totalKg: 48.21, limits: { weightKg: 50 }, check: { by: "Dana", moved: false } });
      expect(n.check!.size).toEqual({ lengthMm: 700, widthMm: 650, heightMm: 900, perimeterMm: 2700 });
      expect(n.systems.map((s) => [s.kg, s.budgetKg, s.leftOut])).toEqual([[5.2, 5, false], [null, null, true], [null, null, false]]);

      await db.insert(schema.cadUpdates).values({ systemId: intake.id, model: "final", did, microversion: v1, onshapeVersionId: v2, label: "V1 v2", memberId: member.id, createdAt: minutes(-3) });
      expect((await loadRobotNumbers(robot.id))!.check!.moved).toBe(true);
      await db.insert(schema.designChecks).values({ robotId: robot.id, model: "final", sig: "1-other", results, createdAt: minutes(-2) });
      expect((await loadRobotNumbers(robot.id))!.check).toMatchObject({ by: null, moved: true });
    });

    it("Save integration keeps the numbers under its day's name; the next board counts from it", async () => {
      await db.insert(schema.reviewComments).values([
        { robotId: robot.id, systemId: arm.id, authorId: member.id, body: "Too low" },
        { robotId: robot.id, systemId: arm.id, authorId: member.id, body: "Fixed?", state: "to_check" },
        { robotId: robot.id, systemId: arm.id, authorId: member.id, body: "Old", state: "done" },
        { robotId: robot.id, systemId: null, authorId: member.id, body: "Wires" },
      ]);
      const plain = await createRobotVersion(robot.id, member.id, "", "");
      expect(plain).toMatchObject({ name: "R1", numbers: null });
      const n = (await loadRobotNumbers(robot.id))!;
      expect(n).toMatchObject({ next: 2, last: null, robotOpen: 1, base: { name: "R1", entries: [{ owner: arm.id, ref: { wvm: "v", wvmid: v1 } }, { owner: intake.id, ref: { wvm: "v", wvmid: v2 } }] } });
      expect(n.systems[0]).toMatchObject({ open: 1, toCheck: 1 });
      const saved = await createRobotVersion(robot.id, member.id, " ", "", numbersOf(n));
      expect(saved.name).toMatch(/^R2 · \w{3} \d+ \w{3}( \d{4})? \d\d:\d\d$/);
      // A plain version after it doesn't take its place.
      await createRobotVersion(robot.id, member.id, "Demo", "");
      const next = (await loadRobotNumbers(robot.id))!;
      expect(next).toMatchObject({ next: 4, last: { name: saved.name, by: "Dana", numbers: { totalKg: 48.21, limitKg: 50, systems: { [arm.id]: { kg: 5.2, open: 1 } } } }, base: { id: saved.id } });
      expect(Object.keys(next.last!.numbers.systems).sort()).toEqual([arm.id, intake.id].sort());
    });

    it("the Release window's: the system's comments, its parts with no material, the robot's lines", async () => {
      const part = (n: number, over: object = {}) => ({ systemId: arm.id, onshapeName: `P${n}`, quantity: 1, sourceDid: did, sourceEid: eid, onshapePartId: `J${n}`, ...over });
      await db.insert(schema.parts).values([part(1), part(2, { material: "6061" }), part(3, { geometry: { onshapeMaterial: "PLA" } }), part(4), part(5, { removedFromCadAt: new Date() }), part(6, { material: " " })]);
      await db.insert(schema.partWeights).values({ key: `${did}:${eid}:J4`, grams: 12 });
      try {
        const r = await loadReleaseNumbers(arm.id, robot.id, true);
        expect(r.comments.map((c) => [c.body, c.state, c.author])).toEqual(expect.arrayContaining([["Too low", "open", "Dana"], ["Fixed?", "to_check", "Dana"]]));
        expect(r.comments).toHaveLength(2);
        expect(r.noMaterial).toBe(2); // not the one weighed by hand
        expect(r.robot).toMatchObject({ totalKg: 48.21, over: { weight: false, size: false }, last: { by: "Dana" }, updated: { label: "V1 v1" } });
        expect((await loadReleaseNumbers(arm.id, robot.id, false)).robot).toBeNull();
      } finally {
        await db.delete(schema.partWeights).where(eq(schema.partWeights.key, `${did}:${eid}:J4`));
      }
    });
  });
