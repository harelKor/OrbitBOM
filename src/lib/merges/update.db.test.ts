// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Merged rows (database): set TEST_DATABASE_URL", () => {});
else
  describe("Merged rows (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { mergeMembers, updateMerged } = await import("./update");

    const tag = randomUUID().slice(0, 8);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `${tag}@t.org`, name: "Merger" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Merge bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Drive" }).returning();
    const made = { systemId: system.id, classification: "inhouse" as const, process1: "laser" };
    const rows = await db.insert(schema.parts).values([{ ...made, onshapeName: "A", quantity: 4 }, { ...made, onshapeName: "B", quantity: 3 }]).returning();
    const [merge] = await db.insert(schema.merges).values({ systemId: system.id, name: "Spacers" }).returning();
    await db.insert(schema.mergeMembers).values(rows.map((p) => ({ mergeId: merge.id, partId: p.id })));
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const counts = async () => (await mergeMembers(merge.id)).map((p) => p.doneProcess1);

    it("counts every piece when several people count at once", async () => {
      await Promise.all(Array.from({ length: 5 }, () => updateMerged(merge.id, { add: { doneProcess1: 1 } }, member.id)));
      expect(await counts()).toEqual([4, 1]);
    });

    it("counting and releasing the row leaves a finished part as it is", async () => {
      const add = await db.insert(schema.parts).values([
        { ...made, onshapeName: "F", quantity: 2, designState: "In Stock" },
        { ...made, onshapeName: "G", quantity: 3, designState: "Not Started", addedProcesses: [{ machine: "cnc", done: 0, qa: false, qaDone: false }] },
        { ...made, onshapeName: "H", quantity: 3, doneProcess1: 3, addedProcesses: [{ machine: "cnc", done: 2, qa: false, qaDone: false }] },
      ]).returning();
      const [row] = await db.insert(schema.merges).values({ systemId: system.id, name: "Mixed" }).returning();
      await db.insert(schema.mergeMembers).values(add.map((p) => ({ mergeId: row.id, partId: p.id })));
      const now = async () => new Map((await mergeMembers(row.id)).map((p) => [p.onshapeName, [p.designState, p.doneProcess1, p.addedProcesses?.[0]?.done ?? null]]));
      expect(await updateMerged(row.id, { add: { doneProcess1: 1 } }, member.id)).toEqual({});
      expect(Object.fromEntries(await now())).toEqual({ F: ["In Stock", 0, null], G: [null, 1, 0], H: [null, 3, 2] });
      expect(await updateMerged(row.id, { status: "Released" }, member.id)).toEqual({});
      expect((await now()).get("F")).toEqual(["In Stock", 0, null]);
    });

    it("renames the merge, not its parts", async () => {
      expect(await updateMerged(merge.id, { displayName: "" }, member.id)).toEqual({ error: "A merged part needs a name." });
      expect(await updateMerged(merge.id, { displayName: "Long spacers" }, member.id)).toEqual({});
      expect((await mergeMembers(merge.id)).map((p) => p.displayName)).toEqual([null, null]);
      expect(await updateMerged(randomUUID(), { note: "x" }, member.id)).toEqual({ error: "Unknown merged part." });
    });

    // Name collision's Merge (Harel, 2026-12-28).
    it("parts merged into one row no longer collide, a third shape still does", async () => {
      const { listSystemParts } = await import("@/lib/data/parts");
      const same = { ...made, partNumber: "1690-T-01", quantity: 1 };
      const two = await db.insert(schema.parts).values([{ ...same, onshapeName: "C", shapeSig: "s1" }, { ...same, onshapeName: "D", shapeSig: "s2" }]).returning();
      const colliding = async () => (await listSystemParts(system.id)).filter((p) => p.nameCollision).map((p) => p.onshapeName).sort();
      expect(await colliding()).toEqual(["C", "D"]);
      const [one] = await db.insert(schema.merges).values({ systemId: system.id, name: "C" }).returning();
      await db.insert(schema.mergeMembers).values(two.map((p) => ({ mergeId: one.id, partId: p.id })));
      expect(await colliding()).toEqual([]);
      await db.insert(schema.parts).values({ ...same, onshapeName: "E", shapeSig: "s3" });
      expect(await colliding()).toEqual(["C", "D", "E"]);
    });
  });
