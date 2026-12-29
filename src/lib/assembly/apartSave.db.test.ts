// "Take it apart" written as drafts. Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { ApartStep } from "./apart";
import { emptyGuide, newShot } from "./guide";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", async (original) => ({ ...(await original<object>()), deleteObject: async () => {}, imageUrl: async (key: string) => `https://r2.test/${key}` }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Take it apart (database): set TEST_DATABASE_URL", () => {});
else
  describe("Take it apart (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { saveStep, approveSteps } = await import("./steps");
    const { saveApart } = await import("./apartSave");
    const { loadAssembly } = await import("@/lib/data/assembly");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Noa", team: "cad" }).returning();
    const [robot, other] = await db.insert(schema.robots).values([{ name: "Apart bot", year: 2027 }, { name: "Other bot", year: 2027 }]).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    await db.insert(schema.parts).values(["P1", "P2", "P3", "P4", "M5"].map((p) => ({ systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: p, onshapeName: p })));
    afterAll(async () => {
      for (const r of [robot, other]) await db.delete(schema.robots).where(eq(schema.robots.id, r.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const step = (title: string, partKeys: string[]): ApartStep => ({ kind: "step", name: "", title, partKeys, camera: null, guide: { ...emptyGuide(), shots: [{ ...newShot(null), moves: [{ items: partKeys, path: [[0, 0, 60]], start: 0, end: 1, at: [] }] }], tools: ["4 mm hex key"] }, inner: [] });
    const at = { systemId: system.id, subCode: null };
    const column = async (sub: string | null = null) => (await loadAssembly(robot.id, { drafts: true })).steps.filter((s) => s.systemId === system.id && s.subCode === sub);

    it("adds the steps after the ones there, as drafts, a sub-assembly with its own", async () => {
      await saveStep(robot.id, member.id, { ...at, kind: "step", subRef: null, title: "Mount", body: "", critical: false, partKeys: ["d:e:P1"], camera: null, imageKey: null });
      const box: ApartStep = { ...step("", ["d:e:P2", "d:e:M5#a"]), kind: "sub", name: "Gearbox", inner: [step("Plate", ["d:e:P2"]), step("M5", ["d:e:M5#a"])] };
      const r = await saveApart(robot.id, member.id, { ...at, steps: [box, step("Last", ["d:e:P3", "d:e:M5#b"])] });
      expect(r.count).toBe(4);
      const main = await column();
      expect(main.map((s) => [s.kind, s.title, s.draft])).toEqual([["step", "Mount", false], ["sub", expect.anything(), true], ["step", "Last", true]]);
      expect(main[1].id).toBe(r.id);
      expect(main[2]).toMatchObject({ partKeys: ["d:e:P3", "d:e:M5#b"], guide: { tools: ["4 mm hex key"], shots: [{ moves: [{ path: [[0, 0, 60]] }] }] } });
      const inner = await column(main[1].subRef);
      expect(inner.map((s) => [s.title, s.partKeys, s.draft])).toEqual([["Plate", ["d:e:P2"], true], ["M5", ["d:e:M5#a"], true]]);
      // Builders see none of it before it is approved.
      expect((await loadAssembly(robot.id)).steps.map((s) => s.title)).toEqual(["Mount"]);
      await approveSteps(robot.id, [main[2].id]);
      expect((await loadAssembly(robot.id)).steps.map((s) => s.title)).toContain("Last");
    });
    it("writes none of it when one can't be, or when it was written already", async () => {
      const before = (await loadAssembly(robot.id, { drafts: true })).steps.length;
      const parts = (steps: ApartStep[]) => saveApart(robot.id, member.id, { ...at, steps });
      await expect(parts([step("Fine", ["d:e:P4"]), step("", ["d:e:P4"])])).rejects.toThrow("title");
      await expect(parts([step("Again", ["d:e:P3"])])).rejects.toThrow("already");
      await expect(parts([step("All the screws", ["d:e:M5"])])).rejects.toThrow("already"); // two of its copies are in steps
      await expect(parts([step("In the gearbox", ["d:e:P2#x"])])).rejects.toThrow("already");
      await expect(parts([])).rejects.toThrow("Nothing");
      await expect(saveApart(other.id, member.id, { ...at, steps: [step("Fine", ["d:e:P4"])] })).rejects.toThrow("isn't on this robot");
      expect((await loadAssembly(robot.id, { drafts: true })).steps).toHaveLength(before);
    });
  });
