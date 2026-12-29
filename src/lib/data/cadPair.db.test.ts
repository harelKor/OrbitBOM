// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Robot A and Robot B on the CAD page (database): set TEST_DATABASE_URL", () => {});
else
  describe("Robot A and Robot B on the CAD page (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { addComment } = await import("@/lib/reviews/comments");
    const { loadCadPair, otherComments } = await import("./cadPair");
    const { loadRobotReview, reviewCounts } = await import("./cadReview");

    const year = 2091; // no other test's season
    const at = (branch: string) => `https://cad.onshape.com/documents/${"a".repeat(24)}/w/${branch.repeat(24)}/e/${"b".repeat(24)}`;
    const u = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId: u, email: `${u}@t.org`, name: "Pair member" }).returning();
    const [b] = await db.insert(schema.robots).values({ name: "Pair B", year, kind: "robot_b" }).returning();
    const [drive, arm] = await db.insert(schema.systems).values([{ robotId: b.id, name: "Drive", assemblyUrl: at("1") }, { robotId: b.id, name: "Arm" }]).returning();
    const robots = [b.id];
    const key = (id: string) => `robot-model:${id}`;
    const build = async (id: string, placements: object[]) => {
      const values = { payload: { built: { rev: "r", builtAt: new Date().toISOString(), studios: [], placements } }, microversion: randomUUID(), fetchedAt: new Date() };
      await db.insert(schema.onshapeCache).values({ key: key(id), ...values }).onConflictDoUpdate({ target: schema.onshapeCache.key, set: values });
    };
    const placed = [{ s: 0, k: "d:e:p", t: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], g: 0 }];
    afterAll(async () => {
      await db.delete(schema.onshapeCache).where(inArray(schema.onshapeCache.key, robots.map(key)));
      await db.delete(schema.robots).where(inArray(schema.robots.id, robots));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    let a: typeof b;
    let driveA: typeof drive;
    it("is nothing until Robot A is linked and has something in 3D", async () => {
      await build(b.id, placed);
      expect(await loadCadPair(b.id, null)).toBeNull(); // no Robot A
      [a] = await db.insert(schema.robots).values({ name: "Pair A", year, kind: "robot_a" }).returning();
      robots.push(a.id);
      [driveA] = await db.insert(schema.systems).values({ robotId: a.id, name: "Drivetrain" }).returning();
      expect(await loadCadPair(b.id, null)).toBeNull(); // not linked
      await db.update(schema.systems).set({ assemblyUrl: at("2") }).where(eq(schema.systems.id, driveA.id));
      expect(await loadCadPair(b.id, null)).toBeNull(); // linked, no 3D yet
      await build(a.id, []);
      expect(await loadCadPair(b.id, null)).toBeNull(); // an empty assembly
      await build(a.id, placed);
      expect(await loadCadPair(b.id, null)).toMatchObject({ label: "Robot B", other: { id: a.id, label: "Robot A", final: true, basepart: false }, twins: { [drive.id]: driveA.id } });
      expect(await loadCadPair(a.id, null)).toMatchObject({ label: "Robot A", other: { id: b.id, label: "Robot B" }, twins: { [driveA.id]: drive.id } });
    });

    it("gives the other robot's comments, tagged, and leaves every count to its own robot", async () => {
      const onB = await addComment(member, { systemId: drive.id, body: "Too thin" });
      const onArm = await addComment(member, { systemId: arm.id, body: "Only Robot B has an arm" });
      const onA = await addComment(member, { systemId: driveA.id, body: "Fixed on A?" });
      const seen = await otherComments((await loadCadPair(a.id, null))!);
      expect(seen.map((c) => [c.id, c.robot])).toEqual([
        [onB.id, { label: "Robot B", away: true, system: { id: driveA.id, name: "Drivetrain" } }],
        [onArm.id, { label: "Robot B", away: true, system: null }],
      ]);
      expect((await loadRobotReview(a.id, { changes: false })).comments.map((c) => c.id)).toEqual([onA.id]);
      expect(await reviewCounts(a.id)).toEqual({ [driveA.id]: { open: 1, done: 0 } });
    });

    it("doesn't show a robot that's closed to the member, or in Old", async () => {
      expect(await loadCadPair(b.id, new Set([b.id]))).toBeNull();
      expect(await loadCadPair(b.id, new Set([b.id, a.id]))).not.toBeNull();
      await db.update(schema.robots).set({ folder: "old" }).where(eq(schema.robots.id, a.id));
      expect(await loadCadPair(b.id, null)).toBeNull();
      expect(await loadCadPair(a.id, null)).toBeNull();
    });
  });
