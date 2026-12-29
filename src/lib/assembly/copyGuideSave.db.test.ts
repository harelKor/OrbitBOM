// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { emptyGuide, newShot } from "./guide";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;
// Who may see which project is projectAccess's own; here: these robots, as the side panel lists them.
const seen = vi.hoisted(() => ({ robots: [] as unknown[] }));
vi.mock("@/lib/projectAccess", () => ({ listMyRobots: async () => seen.robots }));
vi.mock("@/lib/model/build", () => ({ robotModel: async () => null })); // no 3D: copies keep their names

if (!url) describe.skip("Copy a guide and who is on a step (database): set TEST_DATABASE_URL", () => {});
else
  describe("Copy a guide and who is on a step (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { and, eq, inArray, isNull } = await import("drizzle-orm");
    const { copyGuide, guideOffers } = await import("./copyGuideSave");
    const { saveStep, tickStep, approveSteps } = await import("./steps");
    const { setWorking, whoIsOn } = await import("./workingSave");
    const { WORKING_MS } = await import("./working");

    const tag = randomUUID().slice(0, 8);
    const members = await db.insert(schema.members).values(["Noa Levi", "Ido Bar"].map((name) => ({ userId: randomUUID(), email: `${randomUUID()}@t.org`, name }))).returning();
    const [noa, ido] = members;
    const [b, a] = await db.insert(schema.robots).values([{ name: `B ${tag}`, year: 2027, kind: "robot_b" }, { name: `A ${tag}`, year: 2027, kind: "robot_a" }]).returning();
    const [bArm, aArm, bBase, aBase] = await db.insert(schema.systems).values([{ robotId: b.id, name: "Arm" }, { robotId: a.id, name: "Arm" }, { robotId: b.id, name: "Base" }, { robotId: a.id, name: "Base" }]).returning();
    seen.robots = [b, a].map((r) => ({ ...r, systems: [bArm, aArm, bBase, aBase].filter((s) => s.robotId === r.id).map((s) => ({ ...s, total: 3 })) }));
    const src = { sourceDid: "d", sourceEid: "e", classification: "inhouse" as const };
    const onB = await db.insert(schema.parts).values([
      { ...src, systemId: bArm.id, onshapePartId: "P1", onshapeName: "Plate", shapeSig: "s1" },
      { ...src, systemId: bArm.id, onshapePartId: "P2", onshapeName: "Tube", shapeSig: "s2" },
      { ...src, systemId: bArm.id, onshapePartId: "P3", onshapeName: "Hook", shapeSig: "s3" },
    ]).returning();
    const onA = await db.insert(schema.parts).values([
      { ...src, systemId: aArm.id, onshapePartId: "P1", onshapeName: "Plate", shapeSig: "s1" },
      { ...src, systemId: aArm.id, onshapePartId: "P2", onshapeName: "Tube", shapeSig: "other" },
    ]).returning();
    await db.insert(schema.partQaItems).values([{ partId: onB[0].id, text: "Flat" }, { partId: onB[1].id, text: "Straight" }]);
    afterAll(async () => {
      await db.delete(schema.robots).where(inArray(schema.robots.id, [a.id, b.id]));
      await db.delete(schema.members).where(inArray(schema.members.id, members.map((m) => m.id)));
    });

    const base = { systemId: bArm.id as string | null, subCode: null as string | null, kind: "step" as "step" | "sub" | "system", subRef: null as string | null, body: "", critical: false, camera: null, imageKey: null };
    const shot = { ...newShot({ target: [0, 0, 0], dir: [1, 1, 1], half: 0.2, projection: "ortho" }), text: { en: "Press it in", he: "" } };
    const first = await saveStep(b.id, noa.id, { ...base, title: "Plate", partKeys: ["d:e:P1"], guide: { ...emptyGuide(), tools: ["Press"], shots: [shot] } });
    await saveStep(b.id, noa.id, { ...base, kind: "sub", sub: { name: "Tubes", partKeys: ["d:e:P2"] }, title: "", partKeys: [] });
    const [sub] = await db.select().from(schema.assemblySubs).where(eq(schema.assemblySubs.systemId, bArm.id));
    await saveStep(b.id, noa.id, { ...base, subCode: sub.code, title: "Tube", partKeys: ["d:e:P2"] });
    await saveStep(b.id, noa.id, { ...base, title: "Hook", partKeys: ["d:e:P3"], stepRefs: [first.id] });
    await saveStep(b.id, noa.id, { ...base, systemId: null, kind: "system", systemRef: bArm.id, title: "", partKeys: [] });
    const steps = (systemId: string) => db.select().from(schema.assemblySteps).where(eq(schema.assemblySteps.systemId, systemId)).orderBy(schema.assemblySteps.position);

    it("offers what the other robot has, only where there is nothing", async () => {
      expect(await guideOffers(a.id)).toEqual({ [aArm.id]: { robot: b.name, steps: 3, subs: 1 }, robot: { robot: b.name, steps: 1, subs: 0 } });
      expect(await guideOffers(b.id)).toEqual({}); // Robot A has none to give
    });

    it("copies it all as drafts, says what changed, and brings the QA lines", async () => {
      await tickStep(b.id, noa.id, first.id, true);
      expect(await copyGuide(a.id, ido.id, aArm.id)).toEqual({ steps: 3, look: 2, qa: 1 });
      const got = await steps(aArm.id);
      expect(got).toHaveLength(4);
      expect(got.every((s) => s.draft && s.createdBy === ido.id && s.robotId === null)).toBe(true);
      const by = (t: string) => got.find((s) => s.title === t)!;
      expect(by("Plate")).toMatchObject({ partKeys: ["d:e:P1"], guide: { tools: ["Press"], shots: [{ text: { en: "Press it in" }, imageKey: null }] } });
      expect(by("Plate").guide!.copied).toBeUndefined();
      expect(by("Hook")).toMatchObject({ stepRefs: [by("Plate").id], guide: { copied: { robot: b.name, parts: ["Hook"] } } });
      expect(by("Tube").guide!.copied!.parts).toEqual(["Tube"]);
      expect(await db.select().from(schema.assemblySubs).where(eq(schema.assemblySubs.systemId, aArm.id))).toMatchObject([{ code: sub.code, name: "Tubes" }]);
      expect(await db.select().from(schema.assemblySubParts).where(eq(schema.assemblySubParts.systemId, aArm.id))).toMatchObject([{ partKey: "d:e:P2", code: sub.code }]);
      expect(await db.select().from(schema.assemblyTicks).where(inArray(schema.assemblyTicks.stepId, got.map((s) => s.id)))).toEqual([]);
      // The plate is the same part; the tube changed, so its lines are written again by hand.
      expect(await db.select().from(schema.partQaItems).where(inArray(schema.partQaItems.partId, onA.map((p) => p.id)))).toMatchObject([{ partId: onA[0].id, text: "Flat" }]);
    });

    it("never copies twice, nor over steps", async () => {
      await expect(copyGuide(a.id, ido.id, aArm.id)).rejects.toThrow("Steps are written here already");
      await expect(copyGuide(a.id, ido.id, aBase.id)).rejects.toThrow("no steps here");
      await expect(copyGuide(a.id, ido.id, bArm.id)).rejects.toThrow("no other robot");
      expect(await steps(aArm.id)).toHaveLength(4);
      expect(Object.keys(await guideOffers(a.id))).toEqual(["robot"]);
    });

    it("copies the robot's own column, its system steps to its own systems", async () => {
      expect(await copyGuide(a.id, ido.id, null)).toMatchObject({ steps: 1, look: 0, qa: 0 });
      const own = await db.select().from(schema.assemblySteps).where(and(isNull(schema.assemblySteps.systemId), eq(schema.assemblySteps.robotId, a.id)));
      expect(own).toMatchObject([{ kind: "system", systemRef: aArm.id, draft: true }]);
      expect(await guideOffers(a.id)).toEqual({});
    });

    describe("I'm on it", () => {
      const on = async () => Object.fromEntries([...(await whoIsOn(b.id))].map(([id, w]) => [id, w.by]));

      it("holds one member a step and one step a member", async () => {
        const [second] = (await steps(bArm.id)).filter((s) => s.title === "Hook");
        const third = (await steps(bArm.id)).find((s) => s.title === "Tube")!;
        expect(await setWorking(b.id, noa.id, second.id, true)).toEqual({ ok: true });
        expect(await setWorking(b.id, ido.id, second.id, true)).toMatchObject({ by: { id: noa.id, by: "Noa" } });
        expect(await on()).toEqual({ [second.id]: "Noa" });
        expect(await setWorking(b.id, ido.id, second.id, true, noa.id)).toEqual({ ok: true });
        expect(await on()).toEqual({ [second.id]: "Ido" });
        await setWorking(b.id, ido.id, third.id, true);
        expect(await on()).toEqual({ [third.id]: "Ido" });
        // Someone else's place isn't let go by pressing one's own button again.
        await setWorking(b.id, noa.id, third.id, false);
        expect(await on()).toEqual({ [third.id]: "Ido" });
        await setWorking(b.id, ido.id, third.id, false);
        expect(await on()).toEqual({});
      });

      it("taking over inside a sub-assembly lets the other one go of theirs, not of a step elsewhere", async () => {
        const all = await steps(bArm.id);
        const [whole, inside, hook] = [all.find((s) => s.kind === "sub")!, all.find((s) => s.title === "Tube")!, all.find((s) => s.title === "Hook")!];
        await setWorking(b.id, noa.id, whole.id, true);
        await setWorking(b.id, ido.id, inside.id, true, noa.id);
        expect(await on()).toEqual({ [inside.id]: "Ido" });
        await setWorking(b.id, noa.id, whole.id, true, ido.id);
        expect(await on()).toEqual({ [whole.id]: "Noa" });
        await setWorking(b.id, noa.id, hook.id, true); // moved on before Ido's answer to the question
        await setWorking(b.id, ido.id, inside.id, true, noa.id);
        expect(await on()).toEqual({ [hook.id]: "Noa", [inside.id]: "Ido" });
        await setWorking(b.id, noa.id, hook.id, false);
        await setWorking(b.id, ido.id, inside.id, false);
      });

      it("ends with Done and by itself, and only on steps of the robot that are left to build", async () => {
        const hook = (await steps(bArm.id)).find((s) => s.title === "Hook")!;
        await setWorking(b.id, noa.id, hook.id, true);
        await db.update(schema.assemblyWorking).set({ since: new Date(Date.now() - WORKING_MS - 1000) }).where(eq(schema.assemblyWorking.stepId, hook.id));
        expect(await on()).toEqual({});
        expect(await setWorking(b.id, ido.id, hook.id, true)).toEqual({ ok: true }); // no question for one that ended
        await tickStep(b.id, noa.id, hook.id, true);
        expect(await db.select().from(schema.assemblyWorking).where(eq(schema.assemblyWorking.stepId, hook.id))).toEqual([]);
        expect(await setWorking(b.id, ido.id, hook.id, true)).toEqual({ done: true });
        expect(await setWorking(a.id, ido.id, hook.id, true)).toEqual({ gone: true });
        const draft = (await steps(aArm.id))[0];
        expect(await setWorking(a.id, ido.id, draft.id, true)).toEqual({ gone: true });
        await approveSteps(a.id, [draft.id]);
        expect(await setWorking(a.id, ido.id, draft.id, true)).toEqual({ ok: true });
      });
    });
  });
