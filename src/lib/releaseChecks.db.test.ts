// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("release checklist (database): set TEST_DATABASE_URL", () => {});
else
  describe("release checklist (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq } = await import("drizzle-orm");
    const { loadSystemRelease, setReleaseTick } = await import("./releaseChecks");
    const { statusChangeDeniedFor } = await import("./mode");
    const { LATHE_NEEDS_DRAWING } = await import("./parts/kind");

    const tag = randomUUID().slice(0, 6);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `rel-${tag}@t.org`, name: "Lead" }).returning();
    const [robot, project] = await db.insert(schema.robots).values([{ name: `Rel bot ${tag}`, year: 2027 }, { name: `Rel project ${tag}`, year: 2027, kind: "project" }]).returning();
    const [system, side] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "300" }, { robotId: project.id, name: "Cart" }]).returning();

    afterAll(async () => {
      for (const r of [robot, project]) await db.delete(schema.robots).where(eq(schema.robots.id, r.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("keeps each tick once with who made it, and a new BOM version starts over", async () => {
      await setReleaseTick(system.id, "fits", true, member.id);
      await setReleaseTick(system.id, "fits", true, member.id); // no version yet: still one row
      expect((await loadSystemRelease(system.id))!.ticks).toMatchObject([{ line: "fits", by: "Lead" }]);
      const [version] = await db.insert(schema.systemVersions).values({ systemId: system.id, state: "committed", seq: 1 }).returning();
      await db.update(schema.systems).set({ currentVersionId: version.id }).where(eq(schema.systems.id, system.id));
      expect((await loadSystemRelease(system.id))!.ticks).toEqual([]);
      await setReleaseTick(system.id, "ratios", true, member.id);
      await setReleaseTick(system.id, "ratios", false, member.id);
      expect((await loadSystemRelease(system.id))!.ticks).toEqual([]);
    });

    it("a project has no whole-robot lines", async () => {
      expect((await loadSystemRelease(system.id))!.groups.map((g) => g.id)).toEqual(["system", "robot", "go"]);
      expect((await loadSystemRelease(side.id))!.groups.map((g) => g.id)).toEqual(["system", "go"]);
      // Its numbers go with them; a member the project is closed to gets none, and still ticks.
      expect((await loadSystemRelease(system.id))!.now!.robot).toMatchObject({ check: null, last: null });
      expect((await loadSystemRelease(side.id))!.now!.robot).toBeNull();
      expect((await loadSystemRelease(side.id, false))!.now).toBeNull();
    });

    it("a lathe part is released only with a drawing", async () => {
      const made = { systemId: system.id, classification: "inhouse" as const, material: "Hex", quantity: 1 };
      const [shaft, plate, going] = await db
        .insert(schema.parts)
        .values([{ ...made, onshapeName: "Shaft", process1: "lathe" }, { ...made, onshapeName: "Plate", process1: "laser" }, { ...made, onshapeName: "Going", process1: "lathe", designState: "In Process 1" }])
        .returning();
      const release = (id: string) => statusChangeDeniedFor("edit", [id], { status: "Released" });
      expect(await release(shaft.id)).toBe(LATHE_NEEDS_DRAWING);
      expect(await release(plate.id)).toBeNull();
      expect(await release(going.id)).toBeNull(); // out in the shop already
      await db.insert(schema.partFiles).values({ partId: shaft.id, type: "drawing", r2Key: `t/${tag}`, filename: "shaft.pdf" });
      expect(await release(shaft.id)).toBeNull();
    });

    it("the starter QA lines became the team's lists by part type", async () => {
      const rows = await db.select().from(schema.qaChecklistItems).where(and(eq(schema.qaChecklistItems.text, "Diameter of every step")));
      expect(rows[0]).toMatchObject({ measure: true, rule: { kinds: ["turned"] } });
      expect(await db.select().from(schema.qaChecklistItems).where(eq(schema.qaChecklistItems.text, "Turned diameter"))).toEqual([]);
      expect((await db.select().from(schema.qaChecklistItems).where(eq(schema.qaChecklistItems.text, "All taps and countersinks are done")))[0].rule).toEqual({ kinds: ["plate"], final: true });
    });
  });
