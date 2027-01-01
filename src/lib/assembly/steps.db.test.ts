// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

import { emptyGuide, newShot } from "./guide";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;
const deletedKeys: string[] = [];
// R2 is a fake: stills deleted are noted, and their links are made up.
vi.mock("@/lib/storage/r2", async (original) => ({
  ...(await original<object>()),
  deleteObject: async (key: string) => void deletedKeys.push(key),
  imageUrl: async (key: string) => `https://r2.test/${key}`,
}));

if (!url) describe.skip("Assembly steps (database): set TEST_DATABASE_URL", () => {});
else
  describe("Assembly steps (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray, sql } = await import("drizzle-orm");
    const { restoreFromTrash, purgeTrash } = await import("@/lib/trash");
    const { saveStep, reorderSteps, tickStep, deleteStep, fillStills, planSteps } = await import("./steps");
    const { renameSub, moveSubParts, deleteSub } = await import("./subs");
    const { loadAssembly } = await import("@/lib/data/assembly");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { makeReadiness } = await import("./ready");
    const { makeBook } = await import("./view");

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
      await db.delete(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id));
      for (const r of [robot, other]) await db.delete(schema.robots).where(eq(schema.robots.id, r.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const base = { systemId: system.id as string | null, subCode: null as string | null, kind: "step" as "step" | "sub" | "system", subRef: null as string | null, body: "", critical: false, camera: null, imageKey: null };
    // A sub-assembly "Arm" holding the plate, made by its step (a key not in the BOM is left out).
    const armStep = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Arm", partKeys: ["d:e:P1", "d:e:nope"] }, title: "", partKeys: [] });
    const arm = (await loadAssembly(robot.id)).steps.find((s) => s.id === armStep.id)!.subRef!;
    const order = async () => (await loadAssembly(robot.id)).steps.filter((s) => !s.subCode && s.systemId && s.kind === "step").map((s) => s.title);

    // What the readiness line reads (stock.ts), with the shelf split between the robots as everywhere.
    it("loads how many copies are here, where the rest are and their drawer", async () => {
      const [drawer, shelf] = await db.insert(schema.inventoryLocations).values([{ name: `Drawer ${userId}` }, { name: `Shelf ${userId}` }]).returning();
      const [bot] = await db.insert(schema.robots).values({ name: "Stock bot", year: 2027 }).returning();
      const [sys] = await db.insert(schema.systems).values({ robotId: bot.id, name: "Arm", drawers: { "In Stock": drawer.id } }).returning();
      const [bolt] = await db.insert(schema.inventoryItems).values({ name: `Bolt ${userId}`, inStock: 3, locationId: shelf.id }).returning();
      const src = { systemId: sys.id, sourceDid: "s", sourceEid: "e" };
      const rows = await db
        .insert(schema.parts)
        .values([
          { ...src, onshapePartId: "made", onshapeName: "Made", quantity: 2, classification: "inhouse", process1: "cnc", designState: "In Stock" },
          { ...src, onshapePartId: "qa", onshapeName: "QA", quantity: 1, classification: "inhouse", process1: "cnc", designState: "Ready for QA" },
          { ...src, onshapePartId: "bolt", onshapeName: "Bolt", quantity: 8, classification: "cots", designState: "In Route", cotsDeliveryDate: "2027-02-12", inventoryItemId: bolt.id },
        ])
        .returning();
      try {
        expect((await loadAssembly(bot.id)).parts.every((p) => !p.stock)).toBe(true);
        const stock = Object.fromEntries((await loadAssembly(bot.id, { stock: true })).parts.map((p) => [p.name, p.stock]));
        expect(stock.Made).toMatchObject({ have: 2, place: drawer.id });
        expect(stock.QA).toMatchObject({ have: 0, where: { kind: "qa" } });
        expect(stock.Bolt).toMatchObject({ have: 3, where: { kind: "route" }, due: "2027-02-12", item: bolt.id, place: shelf.id });
      } finally {
        await db.delete(schema.parts).where(inArray(schema.parts.id, rows.map((r) => r.id)));
        await db.delete(schema.robots).where(eq(schema.robots.id, bot.id));
        await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, bolt.id));
        await db.delete(schema.inventoryLocations).where(inArray(schema.inventoryLocations.id, [drawer.id, shelf.id]));
      }
    });

    // Ticking a step puts its in-stock parts in the robot, once; unticking takes them out (Harel, 2026-12-25).
    it("counts a ticked step's parts into the robot", async () => {
      const [bot] = await db.insert(schema.robots).values({ name: "Count bot", year: 2027 }).returning();
      const [sys] = await db.insert(schema.systems).values({ robotId: bot.id, name: "Arm" }).returning();
      const src = { systemId: sys.id, sourceDid: "c", sourceEid: "e", classification: "inhouse" as const, process1: "cnc" };
      const [plate, late] = await db
        .insert(schema.parts)
        .values([
          { ...src, onshapePartId: "plate", onshapeName: "Plate", quantity: 2, designState: "In Stock" },
          { ...src, onshapePartId: "late", onshapeName: "Late", quantity: 1, designState: "Ready for QA" },
        ])
        .returning();
      const inRobot = async (id: string) => (await db.select({ n: schema.parts.inRobot }).from(schema.parts).where(eq(schema.parts.id, id)))[0].n;
      try {
        const s = await saveStep(bot.id, member.id, { ...base, systemId: sys.id, title: "Mount", partKeys: ["c:e:plate", "c:e:late"] });
        const order = async () => (await loadAssembly(bot.id, { stock: true })).parts.map((p) => p.id);
        const was = await order();
        expect(await tickStep(bot.id, member.id, s.id, true)).toEqual({ add: [{ id: plate.id, n: 2 }], left: 1 });
        expect(await order()).toEqual(was); // a part just written stays in its place: the 3D views stay too
        expect(was).toEqual([plate.id, late.id].sort());
        expect([await inRobot(plate.id), await inRobot(late.id)]).toEqual([2, 0]);
        expect(await tickStep(bot.id, member.id, s.id, true)).toEqual({ add: [], left: 0 });
        await tickStep(bot.id, member.id, s.id, false);
        expect(await inRobot(plate.id)).toBe(0);
        expect((await loadAssembly(bot.id)).steps[0].tick).toBeNull();
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, bot.id));
      }
    });

    it("keeps the tick when CAD asks for more, and counts the new ones in once", async () => {
      const [bot] = await db.insert(schema.robots).values({ name: "Grown bot", year: 2027 }).returning();
      const [sys] = await db.insert(schema.systems).values({ robotId: bot.id, name: "Arm" }).returning();
      const [plate] = await db.insert(schema.parts).values({ systemId: sys.id, sourceDid: "g", sourceEid: "e", onshapePartId: "plate", onshapeName: "Plate", classification: "inhouse", process1: "cnc", quantity: 2, designState: "In Stock" }).returning();
      const more = async () => {
        const data = await loadAssembly(bot.id, { stock: true });
        return makeReadiness(makeBook(data), data).step(data.steps[0]).more;
      };
      const row = async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, plate.id)))[0];
      try {
        const s = await saveStep(bot.id, member.id, { ...base, systemId: sys.id, title: "Mount", partKeys: ["g:e:plate"] });
        await tickStep(bot.id, member.id, s.id, true);
        expect(await more()).toBeNull();
        await applyPartChanges([plate.id], { quantity: 4, status: "Secondary Production" }, { memberId: member.id, via: "sync" });
        expect(await row()).toMatchObject({ quantity: 4, inRobot: 2 });
        expect(await more()).toEqual({ copies: 2, here: false });
        expect(await tickStep(bot.id, member.id, s.id, true)).toEqual({ add: [], left: 0 }); // nothing to put in yet
        await applyPartChanges([plate.id], { status: "In Stock" }, { memberId: member.id, via: "ui" });
        expect(await more()).toEqual({ copies: 2, here: true });
        const both = await Promise.all([tickStep(bot.id, member.id, s.id, true), tickStep(bot.id, member.id, s.id, true)]);
        expect(both.flatMap((c) => c.add)).toEqual([{ id: plate.id, n: 2 }]);
        expect((await row()).inRobot).toBe(4);
        expect(await more()).toBeNull();
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, bot.id));
      }
    });

    it("adds steps at the end or before another, and reorders them", async () => {
      const a = await saveStep(robot.id, member.id, { ...base, title: "A", partKeys: ["d:e:P2"] });
      const c = await saveStep(robot.id, member.id, { ...base, title: "C", partKeys: [] });
      await saveStep(robot.id, member.id, { ...base, title: "B", partKeys: [], before: c.id });
      expect(await order()).toEqual(["A", "B", "C"]);
      const ids = (await loadAssembly(robot.id)).steps.filter((s) => !s.subCode && s.systemId && s.kind === "step").map((s) => s.id);
      await reorderSteps(robot.id, system.id, null, [armStep.id, ids[2], ids[0], ids[1]]);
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
      await expect(saveStep(robot.id, member.id, { ...base, subCode: arm, title: "X", partKeys: [], stepRefs: [b.id] })).rejects.toThrow("isn't in this column");
      await deleteStep(robot.id, member.id, c.id);
      expect(await order()).toEqual(["A2", "B"]);

      // Deleting a step another brings in: the ref goes too, and a stale one is left out (ASM-4).
      await tickStep(robot.id, member.id, a.id, true);
      await deleteStep(robot.id, member.id, b.id);
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)?.stepRefs).toEqual([]);
      await saveStep(robot.id, member.id, { ...base, id: a.id, title: "A3", partKeys: ["d:e:P1"], stepRefs: [b.id] });
      const a3 = (await loadAssembly(robot.id)).steps.find((s) => s.id === a.id)!;
      expect(a3.stepRefs).toEqual([]);
      expect(a3.tick?.by).toBe("Noa");
    });

    it("makes sub-assemblies as steps, keeps names, and checks the robot", async () => {
      expect(arm).toBe("n1");
      await renameSub(robot.id, system.id, arm, "Roller arm");
      await expect(renameSub(robot.id, system.id, arm, " ")).rejects.toThrow("name");
      const data = await loadAssembly(robot.id);
      expect(data.subs).toEqual([{ systemId: system.id, code: arm, name: "Roller arm" }]);
      expect(data.parts.map((p) => p.sub).sort()).toEqual([arm, null]);
      // Editing the step renames it and changes its parts (a part in another one moves).
      const wrist = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Wrist", partKeys: ["d:e:P1"] }, title: "Ignored", partKeys: ["d:e:P2"] });
      const w = (await loadAssembly(robot.id)).steps.find((s) => s.id === wrist.id)!;
      expect([w.subRef, w.title, w.partKeys]).toEqual(["n2", "", []]);
      expect((await loadAssembly(robot.id)).parts.map((p) => [p.name, p.sub]).sort()).toEqual([
        ["Plate", "n2"],
        ["Tube", null],
      ]);
      await saveStep(robot.id, member.id, { ...base, id: armStep.id, kind: "sub", subRef: arm, sub: { name: "Arm", partKeys: ["d:e:P1", "d:e:P2"] }, title: "", partKeys: [] });
      const again = await loadAssembly(robot.id);
      expect(again.subs.map((x) => x.name)).toEqual(["Arm", "Wrist"]);
      expect(again.parts.every((p) => p.sub === arm)).toBe(true);
      await moveSubParts(robot.id, system.id, ["d:e:P2"], null);
      expect((await loadAssembly(robot.id)).parts.find((p) => p.name === "Tube")?.sub).toBeNull();
      await deleteSub(robot.id, system.id, "n2", member.id);
      expect((await loadAssembly(robot.id)).steps.some((s) => s.id === wrist.id)).toBe(false);
      await expect(saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: " ", partKeys: [] }, title: "", partKeys: [] })).rejects.toThrow("name");
      await expect(saveStep(robot.id, member.id, { ...base, kind: "sub", subRef: "n9", sub: { name: "X", partKeys: [] }, title: "", partKeys: [] })).rejects.toThrow("gone");
      await expect(saveStep(other.id, member.id, { ...base, title: "X", partKeys: [] })).rejects.toThrow("isn't on this robot");
      await expect(saveStep(robot.id, member.id, { ...base, title: "", partKeys: [] })).rejects.toThrow("title");
      await expect(saveStep(robot.id, member.id, { ...base, subCode: arm, kind: "sub", sub: { name: "X", partKeys: [] }, title: "", partKeys: [] })).rejects.toThrow("system's column");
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
      await expect(saveStep(robot.id, member.id, { ...robotBase, kind: "sub", sub: { name: "X", partKeys: [] }, title: "", partKeys: [] })).rejects.toThrow("system's column");
      await expect(saveStep(robot.id, member.id, { ...base, kind: "system", systemRef: system.id, title: "", partKeys: [] })).rejects.toThrow("robot's column");
      await deleteStep(robot.id, member.id, steps[0].id);
      expect((await loadAssembly(robot.id)).steps.filter((s) => !s.systemId)).toHaveLength(1);
    });

    it("keeps single copies in sub-assemblies; a whole part takes them back", async () => {
      const bolts = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Bolts", partKeys: ["d:e:P2#a", "d:e:P2#b", "d:e:nope#a"] }, title: "", partKeys: [] });
      const code = (await loadAssembly(robot.id)).steps.find((s) => s.id === bolts.id)!.subRef!;
      const items = async (c: string) => ((await loadAssembly(robot.id)).subItems ?? []).filter((x) => x.code === c).map((x) => x.item).sort();
      expect(await items(code)).toEqual(["d:e:P2#a", "d:e:P2#b"]);
      // A step keeps one copy too.
      const one = await saveStep(robot.id, member.id, { ...base, title: "One bolt", partKeys: ["d:e:P2#a"] });
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === one.id)?.partKeys).toEqual(["d:e:P2#a"]);
      await saveStep(robot.id, member.id, { ...base, id: armStep.id, kind: "sub", subRef: arm, sub: { name: "Arm", partKeys: ["d:e:P1", "d:e:P2"] }, title: "", partKeys: [] });
      expect(await items(code)).toEqual([]);
      expect(await items(arm)).toEqual(["d:e:P1", "d:e:P2"]);
      await deleteStep(robot.id, member.id, bolts.id);
      await deleteStep(robot.id, member.id, one.id);
    });

    it("keeps a step's pictures, and takes the stills nothing uses any more", async () => {
      const key = () => `assembly-stills/${randomUUID()}.jpg`;
      const [one, two, three] = [key(), key(), key()];
      const input = { ...base, title: "Pictures", partKeys: ["d:e:P2"] };
      const guide = { ...emptyGuide(), titleHe: "תמונות", tools: ["4 mm hex key"], shots: [{ ...newShot(null), imageKey: one }, { ...newShot(null), imageKey: two }] };
      const { id } = await saveStep(robot.id, member.id, { ...input, imageKey: one, guide });
      const read = async () => (await loadAssembly(robot.id)).steps.find((s) => s.id === id)!;
      expect((await read()).guide).toMatchObject({ titleHe: "תמונות", tools: ["4 mm hex key"], shots: [{ imageUrl: `https://r2.test/${one}` }, { imageKey: two }] });
      // A save that says nothing of the pictures (Claude's tools) leaves them.
      await saveStep(robot.id, member.id, { ...input, id, title: "Renamed", imageKey: one });
      expect((await read()).guide?.shots).toHaveLength(2);
      expect(deletedKeys).not.toContain(two);
      await saveStep(robot.id, member.id, { ...input, id, imageKey: one, guide: { ...guide, shots: [guide.shots[0], { ...guide.shots[1], imageKey: three }] } });
      expect(deletedKeys).toContain(two);
      expect(deletedKeys).not.toContain(one);
      await deleteStep(robot.id, member.id, id);
      const [gone] = await db.select().from(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id)).orderBy(sql`${schema.deletedRecords.deletedAt} desc`).limit(1);
      expect([...(gone.fileKeys ?? [])].sort()).toEqual([one, three].sort());
    });

    it("asks before saving over what someone else saved meanwhile", async () => {
      const input = { ...base, title: "Two people", partKeys: [] };
      const { id } = await saveStep(robot.id, member.id, input);
      const step = async () => (await loadAssembly(robot.id)).steps.find((s) => s.id === id)!;
      const seen = (await step()).updatedAt;
      expect(seen).toBeTruthy();
      await new Promise((r) => setTimeout(r, 5));
      await saveStep(robot.id, member.id, { ...input, id, title: "Theirs", seen });
      await expect(saveStep(robot.id, member.id, { ...input, id, title: "Mine", seen })).rejects.toThrow("Someone else saved this step meanwhile.");
      expect((await step()).title).toBe("Theirs");
      await saveStep(robot.id, member.id, { ...input, id, title: "Mine" });
      expect((await step()).title).toBe("Mine");
      await deleteStep(robot.id, member.id, id);
    });

    it("lets go of a step brought in that comes later after a reorder", async () => {
      const [one, two] = [await saveStep(robot.id, member.id, { ...base, title: "One", partKeys: [] }), await saveStep(robot.id, member.id, { ...base, title: "Two", partKeys: [] })];
      const three = await saveStep(robot.id, member.id, { ...base, title: "Three", partKeys: [], stepRefs: [one.id, two.id] });
      const ids = (await loadAssembly(robot.id)).steps.filter((s) => s.systemId === system.id && !s.subCode).map((s) => s.id).filter((id) => ![one.id, two.id, three.id].includes(id));
      await reorderSteps(robot.id, system.id, null, [...ids, one.id, three.id, two.id]);
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === three.id)!.stepRefs).toEqual([one.id]);
      for (const s of [one, two, three]) await deleteStep(robot.id, member.id, s.id);
    });

    it("unticks a sub-assembly whose parts changed, and says so", async () => {
      const sub = (partKeys: string[], name = "Box") => ({ ...base, kind: "sub" as const, sub: { name, partKeys }, title: "", partKeys: [] });
      const { id, subRef } = await saveStep(robot.id, member.id, sub(["d:e:P2"]));
      const ticked = async () => !!(await loadAssembly(robot.id)).steps.find((s) => s.id === id)!.tick;
      await tickStep(robot.id, member.id, id, true);
      expect((await saveStep(robot.id, member.id, { ...sub(["d:e:P2"], "Box 2"), id, subRef })).unticked).toBe(false);
      expect(await ticked()).toBe(true);
      expect((await saveStep(robot.id, member.id, { ...sub([]), id, subRef })).unticked).toBe(true);
      expect(await ticked()).toBe(false);
      expect((await saveStep(robot.id, member.id, { ...sub(["d:e:P2"]), id, subRef })).unticked).toBe(false); // it wasn't ticked
      await deleteStep(robot.id, member.id, id);
    });

    it("doesn't show a spare copy as one more part", async () => {
      const [plate] = await db.select().from(schema.parts).where(sql`${schema.parts.systemId} = ${system.id} and ${schema.parts.onshapePartId} = 'P1'`);
      const [spare] = await db.insert(schema.parts).values({ systemId: system.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P1", onshapeName: "Plate", isManual: true, spareOf: plate.id }).returning();
      expect((await loadAssembly(robot.id)).parts.filter((p) => p.key === "d:e:P1").map((p) => p.id)).toEqual([plate.id]);
      await db.delete(schema.parts).where(eq(schema.parts.id, spare.id));
    });

    it("draws a still again only when the picture shows something else, and deletes one it doesn't keep", async () => {
      const key = () => `assembly-stills/${randomUUID()}.jpg`;
      const [a, b, c, d] = [key(), key(), key(), key()];
      const { id } = await saveStep(robot.id, member.id, { ...base, title: "Stills", partKeys: [], guide: { ...emptyGuide(), shots: [newShot(null)] } });
      const shot = async () => (await loadAssembly(robot.id)).steps.find((s) => s.id === id)!.guide!.shots[0];
      const x = (await shot()).id;
      await fillStills(robot.id, id, { shots: { [x]: a }, sigs: { [x]: "one" } });
      expect(await shot()).toMatchObject({ imageKey: a, sig: "one" });
      await fillStills(robot.id, id, { shots: { [x]: b }, sigs: { [x]: "one" }, was: { [x]: a } });
      expect((await shot()).imageKey).toBe(a);
      await fillStills(robot.id, id, { shots: { [x]: c }, sigs: { [x]: "two" }, was: { [x]: a } });
      expect(await shot()).toMatchObject({ imageKey: c, sig: "two" });
      // A page still open on the first picture doesn't put its own back.
      await fillStills(robot.id, id, { shots: { [x]: d }, sigs: { [x]: "one" }, was: { [x]: a } });
      expect((await shot()).imageKey).toBe(c);
      expect(deletedKeys).toEqual(expect.arrayContaining([a, b, d]));
      expect(deletedKeys).not.toContain(c);
      await deleteStep(robot.id, member.id, id);
    });

    it("keeps what a step waits for to the steps before it", async () => {
      const add = async (title: string, over: object = {}) => (await saveStep(robot.id, member.id, { ...base, title, partKeys: [], ...over })).id;
      const a = await add("A");
      const b = await add("B", { job: { en: " Frame ", he: "" } });
      const c = await add("C");
      const d = await add("D", { needs: [c, b, randomUUID()] });
      const of = async (id: string) => (await loadAssembly(robot.id)).steps.find((s) => s.id === id)!;
      expect([(await of(a)).needs, (await of(b)).job, (await of(d)).needs]).toEqual([null, { en: "Frame", he: "" }, [b, c]]);
      // On approved steps, all at once; what comes later in the column is left out.
      await planSteps(robot.id, system.id, [{ id: b, needs: [a, d] }, { id: c, needs: [a], job: { en: "Wheel", he: "גלגל" } }]);
      expect([(await of(b)).needs, (await of(b)).job?.en, (await of(c)).needs, (await of(c)).job]).toEqual([[a], "Frame", [a], { en: "Wheel", he: "גלגל" }]);
      await expect(planSteps(robot.id, system.id, [{ id: randomUUID(), needs: [] }])).rejects.toThrow("gone");
      // An edit that says nothing of them leaves them.
      await saveStep(robot.id, member.id, { ...base, id: c, title: "C2", partKeys: [] });
      expect((await of(c)).job?.en).toBe("Wheel");
      // Deleted: what waited for it waits for what it waited for.
      await deleteStep(robot.id, member.id, b);
      expect((await of(d)).needs!.sort()).toEqual([a, c].sort());
      // Moved before a step it waited for: it doesn't any more.
      const ids = (await loadAssembly(robot.id)).steps.filter((s) => s.systemId === system.id && !s.subCode).map((s) => s.id);
      await reorderSteps(robot.id, system.id, null, [...ids.filter((id) => ![a, c, d].includes(id)), a, d, c]);
      expect((await of(d)).needs).toEqual([a]);
      for (const id of [a, c, d]) await deleteStep(robot.id, member.id, id);
    });

    it("brings a sub-assembly's step back only with its sub-assembly", async () => {
      const box = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Hood", partKeys: [] }, title: "", partKeys: [] });
      const inside = await saveStep(robot.id, member.id, { ...base, subCode: box.subRef, title: "Hinge", partKeys: [] });
      await deleteStep(robot.id, member.id, inside.id);
      await deleteStep(robot.id, member.id, box.id);
      const find = async (like: string) => (await db.select().from(schema.deletedRecords).where(sql`${schema.deletedRecords.deletedBy} = ${member.id} and ${schema.deletedRecords.label} like ${like}`))[0];
      const step = await find("Hinge%");
      await expect(restoreFromTrash(step.id)).rejects.toThrow("Restore that first");
      await restoreFromTrash((await find("Hood%")).id);
      await restoreFromTrash(step.id);
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === inside.id)?.subCode).toBe(box.subRef);
      await deleteStep(robot.id, member.id, box.id);
      await db.delete(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id));
    });

    it("deletes a sub-assembly with its step, its steps and its parts list", async () => {
      await saveStep(robot.id, member.id, { ...base, subCode: arm, title: "Inside", partKeys: ["d:e:P1"] });
      await deleteStep(robot.id, member.id, armStep.id);
      const data = await loadAssembly(robot.id);
      expect(data.subs).toEqual([]);
      expect(data.steps.some((s) => s.subCode === arm || s.subRef === arm)).toBe(false);
      expect(data.parts.every((p) => p.sub === null)).toBe(true);
    });

    it("keeps a deleted sub-assembly in Recently deleted: Bring back puts it all back, the purge takes its stills", async () => {
      const [s1, s2, s3] = [1, 2, 3].map(() => `assembly-stills/${randomUUID()}.jpg`);
      const gear = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Gearbox", partKeys: ["d:e:P1"] }, title: "", partKeys: [], imageKey: s1 });
      const code = (await loadAssembly(robot.id)).steps.find((s) => s.id === gear.id)!.subRef!;
      const first = await saveStep(robot.id, member.id, { ...base, subCode: code, title: "Press bearings", partKeys: ["d:e:P1"], imageKey: s2 });
      const second = await saveStep(robot.id, member.id, { ...base, subCode: code, title: "Close it", partKeys: [], stepRefs: [first.id], imageKey: s3 });
      await tickStep(robot.id, member.id, first.id, true);
      // A later step of the system's column brings the gearbox step in, after another one.
      const keep = await saveStep(robot.id, member.id, { ...base, title: "Keep", partKeys: [] });
      const mount = await saveStep(robot.id, member.id, { ...base, title: "Mount", partKeys: ["d:e:P2"], stepRefs: [gear.id, keep.id] });
      const before = await loadAssembly(robot.id);

      await deleteStep(robot.id, member.id, gear.id);
      const gone = await loadAssembly(robot.id);
      expect(gone.subs.some((x) => x.code === code)).toBe(false);
      expect(gone.steps.some((s) => [gear.id, first.id, second.id].includes(s.id))).toBe(false);
      expect(gone.steps.find((s) => s.id === mount.id)?.stepRefs).toEqual([keep.id]);
      expect(deletedKeys).not.toContain(s2);
      // A new sub-assembly doesn't take the code of the one in Recently deleted.
      const other = await saveStep(robot.id, member.id, { ...base, kind: "sub", sub: { name: "Other", partKeys: [] }, title: "", partKeys: [] });
      expect((await loadAssembly(robot.id)).steps.find((s) => s.id === other.id)?.subRef).not.toBe(code);
      await deleteStep(robot.id, member.id, other.id);

      const [entry] = await db.select().from(schema.deletedRecords).where(sql`${schema.deletedRecords.kind} = 'sub' and ${schema.deletedRecords.label} like 'Gearbox%'`);
      expect(entry.label).toBe("Gearbox · Intake");
      expect([...entry.fileKeys].sort()).toEqual([s1, s2, s3].sort());
      await restoreFromTrash(entry.id);
      const back = await loadAssembly(robot.id);
      const pick = (d: typeof back) => ({
        subs: d.subs.filter((x) => x.code === code),
        parts: d.parts.filter((p) => p.sub === code).map((p) => p.name),
        steps: d.steps.filter((s) => [gear.id, first.id, second.id, mount.id].includes(s.id)).map((s) => ({ id: s.id, title: s.title, stepRefs: s.stepRefs, imageKey: s.imageKey, tick: s.tick?.by ?? null })),
      });
      expect(pick(back)).toEqual(pick(before));
      expect(back.steps.find((s) => s.id === mount.id)?.stepRefs).toEqual([gear.id, keep.id]);

      // Deleted again and left past 30 days: the purge deletes its stills.
      await deleteStep(robot.id, member.id, gear.id);
      await db.update(schema.deletedRecords).set({ deletedAt: sql`now() - interval '31 days'` }).where(eq(schema.deletedRecords.deletedBy, member.id));
      await purgeTrash();
      expect(deletedKeys).toEqual(expect.arrayContaining([s1, s2, s3]));
      expect(await db.select().from(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id))).toHaveLength(0);
    });
  });
