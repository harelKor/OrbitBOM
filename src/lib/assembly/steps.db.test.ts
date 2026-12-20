// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Assembly steps (database): set TEST_DATABASE_URL", () => {});
else
  describe("Assembly steps (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { saveStep, reorderSteps, tickStep, deleteStep } = await import("./steps");
    const { saveSubs, renameSub } = await import("./subs");
    const { loadAssembly } = await import("@/lib/data/assembly");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Noa", team: "build" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Assembly bot", year: 2027 }).returning();
    const [other] = await db.insert(schema.robots).values({ name: "Other bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    await db.insert(schema.parts).values([
      { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P1", onshapeName: "Plate", partNumber: "1690-26-421-01" },
      { systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P2", onshapeName: "Tube", partNumber: "1690-26-401-01" },
    ]);
    afterAll(async () => {
      for (const r of [robot, other]) await db.delete(schema.robots).where(eq(schema.robots.id, r.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const base = { systemId: system.id as string | null, subCode: null as string | null, kind: "step" as "step" | "sub" | "system", subRef: null as string | null, body: "", critical: false, camera: null, imageKey: null };
    // A sub-assembly "42" holding the plate, as the panel saves it.
    await saveSubs(robot.id, system.id, { subs: [{ code: "42", name: "Arm", isNew: true }], parts: { "d:e:P1": "42", "d:e:nope": "42" } });
    const order = async () => (await loadAssembly(robot.id)).steps.filter((s) => !s.subCode && s.systemId).map((s) => s.title);

    it("adds steps at the end or before another, and reorders them", async () => {
      const a = await saveStep(robot.id, member.id, { ...base, title: "A", partKeys: ["d:e:P2"] });
      const c = await saveStep(robot.id, member.id, { ...base, title: "C", partKeys: [] });
      await saveStep(robot.id, member.id, { ...base, title: "B", partKeys: [], before: c.id });
      expect(await order()).toEqual(["A", "B", "C"]);
      const ids = (await loadAssembly(robot.id)).steps.filter((s) => !s.subCode && s.systemId).map((s) => s.id);
      await reorderSteps(robot.id, system.id, null, [ids[2], ids[0], ids[1]]);
      expect(await order()).toEqual(["C", "A", "B"]);
      await expect(reorderSteps(robot.id, system.id, null, [ids[0]])).rejects.toThrow("changed meanwhile");

      // A tick stays through a text edit and goes when the parts change.
      await tickStep(robot.id, member.id, a.id, true);
      await saveStep(robot.id, member.id, { ...base, id: a.id, title: "A2", partKeys: ["d:e:P2"] });
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)?.tick?.by).toBe("Noa");
      await saveStep(robot.id, member.id, { ...base, id: a.id, title: "A2", partKeys: ["d:e:P1"] });
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)?.tick).toBeNull();
      // Bringing an earlier step in whole: kept, and changing it clears the tick too.
      await tickStep(robot.id, member.id, a.id, true);
      const b = (await loadAssembly(robot.id)).steps.find((s) => s.title === "B")!;
      await saveStep(robot.id, member.id, { ...base, id: a.id, title: "A2", partKeys: ["d:e:P1"], stepRefs: [b.id] });
      const a2 = (await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)!;
      expect(a2.stepRefs).toEqual([b.id]);
      expect(a2.tick).toBeNull();
      await expect(saveStep(robot.id, member.id, { ...base, subCode: "42", title: "X", partKeys: [], stepRefs: [b.id] })).rejects.toThrow("isn't in this column");
      await deleteStep(robot.id, c.id);
      expect(await order()).toEqual(["A2", "B"]);

      // Deleting a step another brings in: the ref goes too, and a stale one is left out (ASM-4).
      await tickStep(robot.id, member.id, a.id, true);
      await deleteStep(robot.id, b.id);
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)?.stepRefs).toEqual([]);
      await saveStep(robot.id, member.id, { ...base, id: a.id, title: "A3", partKeys: ["d:e:P1"], stepRefs: [b.id] });
      const a3 = (await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)!;
      expect(a3.stepRefs).toEqual([]);
      expect(a3.tick?.by).toBe("Noa");
    });

    it("groups parts by the team's sub-assemblies, keeps names, and checks the robot", async () => {
      await renameSub(robot.id, system.id, "42", "Roller arm");
      await expect(renameSub(robot.id, system.id, "42", " ")).rejects.toThrow("name");
      await saveStep(robot.id, member.id, { ...base, kind: "sub", subRef: "42", title: "", partKeys: [] });
      const data = await loadAssembly(robot.id);
      expect(data.subs).toEqual([{ systemId: system.id, code: "42", name: "Roller arm" }]);
      expect(data.parts.map((p) => p.sub).sort()).toEqual(["42", null]);
      await expect(saveStep(robot.id, member.id, { ...base, kind: "sub", subRef: "n9", title: "", partKeys: [] })).rejects.toThrow("gone");
      await expect(saveStep(other.id, member.id, { ...base, title: "X", partKeys: [] })).rejects.toThrow("isn't on this robot");
      await expect(saveStep(robot.id, member.id, { ...base, title: "", partKeys: [] })).rejects.toThrow("title");
      await expect(saveStep(robot.id, member.id, { ...base, subCode: "42", kind: "sub", subRef: "42", title: "", partKeys: [] })).rejects.toThrow("system's column");
    });

    it("keeps steps in the robot's own column, with system steps", async () => {
      const robotBase = { ...base, systemId: null };
      const sysStep = await saveStep(robot.id, member.id, { ...robotBase, kind: "system", systemRef: system.id, title: "", partKeys: [] });
      await saveStep(robot.id, member.id, { ...robotBase, title: "Bolt it on", partKeys: ["d:e:P2"], before: sysStep.id });
      const steps = (await loadAssembly(robot.id)).steps.filter((s) => !s.systemId);
      expect(steps.map((s) => [s.title, s.kind, s.systemRef])).toEqual([
        ["Bolt it on", "step", null],
        ["", "system", system.id],
      ]);
      await reorderSteps(robot.id, null, null, [steps[1].id, steps[0].id]);
      expect((await loadAssembly(robot.id)).steps.filter((s) => !s.systemId).map((s) => s.title)).toEqual(["", "Bolt it on"]);
      await tickStep(robot.id, member.id, steps[0].id, true);
      await expect(tickStep(other.id, member.id, steps[0].id, true)).rejects.toThrow("gone");
      await expect(saveStep(robot.id, member.id, { ...robotBase, kind: "sub", subRef: "42", title: "", partKeys: [] })).rejects.toThrow("system's column");
      await expect(saveStep(robot.id, member.id, { ...base, kind: "system", systemRef: system.id, title: "", partKeys: [] })).rejects.toThrow("robot's column");
      await deleteStep(robot.id, steps[0].id);
      expect((await loadAssembly(robot.id)).steps.filter((s) => !s.systemId)).toHaveLength(1);
    });

    it("saves sub-assemblies whole: new, renamed, reordered, deleted with their steps", async () => {
      await saveStep(robot.id, member.id, { ...base, subCode: "42", title: "Inside", partKeys: ["d:e:P1"] });
      await expect(saveSubs(robot.id, system.id, { subs: [{ code: "42", name: "Arm", isNew: true }], parts: {} })).rejects.toThrow("meanwhile");
      await expect(saveSubs(robot.id, system.id, { subs: [{ code: "n1", name: "  " , isNew: true }], parts: {} })).rejects.toThrow("name");
      const r = await saveSubs(robot.id, system.id, { subs: [{ code: "n1", name: "Wrist", isNew: true }], parts: { "d:e:P2": "n1", "d:e:P1": "42" } });
      // "42" left out: gone with its own step and the sub-assembly step that opened it.
      expect(r).toEqual({ deletedSubs: 1, deletedSteps: 2 });
      const data = await loadAssembly(robot.id);
      expect(data.subs.map((x) => x.name)).toEqual(["Wrist"]);
      expect(data.steps.some((s) => s.subCode === "42" || s.subRef === "42")).toBe(false);
      expect(data.parts.map((p) => [p.name, p.sub]).sort()).toEqual([
        ["Plate", null],
        ["Tube", "n1"],
      ]);
    });
  });