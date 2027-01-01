// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Audit 2026-11-25 (BOM-1, FAB-1, FAB-2, FAB-3): a laser → QA → CNC part through To Fab's batches
// keeps its laser count and its QA approval.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ id: "", name: "Fab Tester" }));
const gate = vi.hoisted(() => ({ denied: async (): Promise<string | null> => null }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/storage/r2", async (real) => ({ ...(await real<object>()), objectSize: async () => 10 }));
vi.mock("@/lib/mode", () => ({ requireCapability: async () => who, statusChangeDenied: () => gate.denied() }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Fab batches across processes (database): set TEST_DATABASE_URL", () => {});
else
  describe("Fab batches across processes (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyPartChanges } = await import("./parts/apply");
    const { createFabBatch, moveToFabBatch, startFabBatch, takeFabParts, gatherMyBatches, updateGroup } = await import("@/app/(app)/groups/actions");
    const { computeStatus, partStatusLabel } = await import("./status");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: who.name }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Fab bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const cnc = { machine: "cnc", done: 0, qa: true, qaDone: false };
    const row = { systemId: system.id, material: "3mm 6061-T6", quantity: 2, process1: "laser", addedProcesses: [cnc] };
    const [plate, second, done] = await db
      .insert(schema.parts)
      .values([
        { ...row, onshapeName: `Plate ${tag}`, designState: "Released" },
        // Already through the laser and approved for CNC, loose under Released.
        { ...row, onshapeName: `Side ${tag}`, designState: null, doneProcess1: 2, addedProcesses: [{ ...cnc, qaDone: true }] },
        { ...row, onshapeName: `Done ${tag}`, designState: "In Stock" },
      ])
      .returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const read = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const batchOf = async (id: string) =>
      (await db.select({ id: schema.partGroups.id, machine: schema.partGroups.machine }).from(schema.groupMembers).innerJoin(schema.partGroups, eq(schema.partGroups.id, schema.groupMembers.groupId)).where(eq(schema.groupMembers.partId, id)))[0];

    it("laser, then QA, then a CNC batch that keeps the laser's count", async () => {
      expect(await createFabBatch(robot.id, [plate.id], "laser")).not.toHaveProperty("error");
      await applyPartChanges([plate.id], { add: { doneProcess1: 2 } }, { memberId: member.id, via: "ui" });
      let p = await read(plate.id);
      expect(computeStatus(p)).toBe("Ready for QA");
      // BOM-1: no count at CNC before the QA.
      await applyPartChanges([plate.id], { addAt: { process: 2, delta: 1 } }, { memberId: member.id, via: "ui" });
      expect((await read(plate.id)).addedProcesses[0].done).toBe(0);
      await applyPartChanges([plate.id], { qa: "approve" }, { memberId: member.id, via: "ui" });
      expect(await batchOf(plate.id)).toBeUndefined();
      // FAB-1: batching it at CNC leaves its laser count and its QA alone.
      expect(await createFabBatch(robot.id, [plate.id], "cnc")).not.toHaveProperty("error");
      p = await read(plate.id);
      expect(p.doneProcess1).toBe(2);
      expect(p.addedProcesses[0]).toMatchObject({ done: 0, qaDone: true });
      expect((await batchOf(plate.id))?.machine).toBe("cnc");
    });

    it("joins and sets a CNC batch at each part's process", async () => {
      const batch = (await batchOf(plate.id))!;
      // FAB-2: the batch's own status is Released P2+; joining it used to fail with "Unknown status."
      expect(await moveToFabBatch(batch.id, [second.id], null, "Released P2+")).not.toHaveProperty("error");
      expect((await read(second.id)).doneProcess1).toBe(2);
      await applyPartChanges([plate.id, second.id], { status: "In Process 1", atProcess: true }, { memberId: member.id, via: "ui" });
      for (const id of [plate.id, second.id]) {
        const p = await read(id);
        expect(partStatusLabel(p)).toBe("In Process 2");
        expect(p.doneProcess1).toBe(2);
        expect(p.addedProcesses[0].qaDone).toBe(true);
      }
    });

    it("a part joining a batch never takes a status past being made", async () => {
      const [first, joins] = await db.insert(schema.parts).values([{ ...row, addedProcesses: [], onshapeName: `First ${tag}`, designState: "Released" }, { ...row, addedProcesses: [], onshapeName: `Joins ${tag}`, designState: null, doneProcess1: 1 }]).returning();
      await createFabBatch(robot.id, [first.id], "laser");
      const batch = (await batchOf(first.id))!;
      const before = computeStatus(await read(joins.id));
      for (const status of ["Post Processing", "Ready for QA", "In Stock", "Reproduction"]) {
        expect(await moveToFabBatch(batch.id, [joins.id], null, status)).not.toHaveProperty("error");
        expect((await batchOf(joins.id))!.id).toBe(batch.id);
        const now = await read(joins.id);
        expect([status, computeStatus(now), now.doneProcess1]).toEqual([status, before, 1]);
        await db.delete(schema.groupMembers).where(eq(schema.groupMembers.partId, joins.id));
      }
      expect(await moveToFabBatch(batch.id, [joins.id], null, "Nonsense")).toHaveProperty("error");
    });

    it("a part finished while a batch was being made isn't sent back", async () => {
      const [p] = await db.insert(schema.parts).values({ ...row, addedProcesses: [], onshapeName: `Race ${tag}`, designState: null, doneProcess1: 1 }).returning();
      const { denied } = gate;
      // Someone counts the last piece between the first look and the write.
      gate.denied = async () => {
        await applyPartChanges([p.id], { add: { doneProcess1: 1 } }, { memberId: member.id, via: "ui" });
        return null;
      };
      const r = await createFabBatch(robot.id, [p.id], "laser", "In Process 1").finally(() => (gate.denied = denied));
      expect(r).toHaveProperty("error");
      expect(await batchOf(p.id)).toBeUndefined();
      expect(await read(p.id)).toMatchObject({ doneProcess1: 2 });
    });

    // Harel, 2026-11-26: a status picked at CNC keeps the laser's count and the QA.
    it("keeps the laser's work when a status is picked at CNC", async () => {
      await applyPartChanges([plate.id], { status: "Post Processing" }, { memberId: member.id, via: "ui" });
      let p = await read(plate.id);
      expect(partStatusLabel(p)).toBe("Post Processing");
      expect(p.doneProcess1).toBe(2);
      expect(p.addedProcesses[0].qaDone).toBe(true);
      // The Finished drop (and the post-processing tick): the final QA, every process made.
      await applyPartChanges([plate.id], { status: "Ready for QA", atProcess: true }, { memberId: member.id, via: "ui" });
      p = await read(plate.id);
      expect(computeStatus(p)).toBe("Ready for QA");
      expect(p.doneProcess1).toBe(2);
      expect(p.addedProcesses[0]).toMatchObject({ done: 2, qaDone: true });
      // Reproduction still starts over from Process 1.
      await applyPartChanges([plate.id], { status: "Reproduction", note: "Bent" }, { memberId: member.id, via: "ui" });
      expect((await read(plate.id)).doneProcess1).toBe(0);
    });

    it("refuses finished parts in a new batch", async () => {
      // FAB-3: a finished card can't start a batch (it used to go back to Released).
      const r = await createFabBatch(robot.id, [done.id], "laser");
      expect(r).toHaveProperty("error");
      expect((await read(done.id)).designState).toBe("In Stock");
    });

    // Next up's "I'm on it" (Harel, 2026-12-24).
    it("starts a waiting batch once, for whoever pressed first", async () => {
      const [plateC] = await db.insert(schema.parts).values({ ...row, onshapeName: `Next ${tag}`, designState: "Released" }).returning();
      expect(await createFabBatch(robot.id, [plateC.id], "laser")).not.toHaveProperty("error");
      const batch = (await batchOf(plateC.id))!;
      const maker = async () => (await db.select({ madeBy: schema.partGroups.madeBy }).from(schema.partGroups).where(eq(schema.partGroups.id, batch.id)))[0].madeBy;
      await db.update(schema.partGroups).set({ madeBy: "Lead" }).where(eq(schema.partGroups.id, batch.id));
      expect(await startFabBatch(batch.id, "Lead")).not.toHaveProperty("error");
      expect(await maker()).toBe(who.name);
      expect(computeStatus(await read(plateC.id))).toBe("In Process 1");
      // Another phone still showing it: refused, and neither the maker nor the count changes.
      await applyPartChanges([plateC.id], { add: { doneProcess1: 1 } }, { memberId: member.id, via: "ui" });
      const me = who.name;
      who.name = "Late";
      expect(await startFabBatch(batch.id, "Lead")).toHaveProperty("error");
      who.name = me;
      expect(await maker()).toBe(me);
      expect((await read(plateC.id)).doneProcess1).toBe(1);
    });

    // Work mode (Harel, 2026-12-25).
    it("leaves a new batch with nobody, or with whoever it's for", async () => {
      const [a, b] = await db.insert(schema.parts).values([{ ...row, onshapeName: `Free ${tag}`, designState: "Released" }, { ...row, material: "4mm 6061-T6", onshapeName: `Given ${tag}`, designState: "Released" }]).returning();
      await createFabBatch(robot.id, [a.id], "laser");
      await createFabBatch(robot.id, [b.id], "laser", undefined, undefined, { madeBy: "Noa", priority: "critical" });
      const group = async (id: string) => (await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, (await batchOf(id))!.id)))[0];
      expect((await group(a.id)).madeBy).toBeNull();
      expect(await group(b.id)).toMatchObject({ madeBy: "Noa", priority: "critical" });
      // Taking over one already being made changes only its maker.
      const g = await group(b.id);
      await startFabBatch(g.id, "Noa");
      await db.update(schema.partGroups).set({ madeBy: "Noa" }).where(eq(schema.partGroups.id, g.id));
      expect(await startFabBatch(g.id, "Noa")).not.toHaveProperty("error");
      expect((await group(b.id)).madeBy).toBe(who.name);
    });

    it("takes a loose part as a batch of the member's own, once", async () => {
      const [p, bare] = await db.insert(schema.parts).values([{ ...row, onshapeName: `Loose ${tag}`, designState: "Released" }, { ...row, material: null, onshapeName: `Bare ${tag}`, designState: "Released" }]).returning();
      expect(await takeFabParts(robot.id, [p.id], null)).not.toHaveProperty("error");
      expect(computeStatus(await read(p.id))).toBe("In Process 1");
      const batch = (await batchOf(p.id))!;
      expect(batch.machine).toBe("laser");
      expect(await takeFabParts(robot.id, [p.id], null)).toHaveProperty("error");
      expect((await batchOf(p.id))!.id).toBe(batch.id);
      expect(await takeFabParts(robot.id, [bare.id], null)).toHaveProperty("error");
      expect(await batchOf(bare.id)).toBeUndefined();
    });

    // "Automatically batch parts with the same material that are in You're making" (Harel, 2026-12-30).
    it("puts what a member is making of one material in one batch, once", async () => {
      const me = who.name;
      who.name = `Gatherer ${tag}`;
      const mk = async (name: string, more = {}) => (await db.insert(schema.parts).values({ ...row, addedProcesses: [], onshapeName: `${name} ${tag}`, designState: "Released", ...more }).returning())[0];
      const group = async (id: string) => (await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, (await batchOf(id))!.id)))[0];
      const [a, b, c, thick, coded, late] = [await mk("G1"), await mk("G2"), await mk("G3"), await mk("G6mm", { material: "6mm 6061-T6" }), await mk("Coded"), await mk("Late")];
      expect(await takeFabParts(robot.id, [a.id], null)).not.toHaveProperty("error");
      const first = await group(a.id);
      const run = async (id: string) => db.select().from(schema.fabTimes).where(eq(schema.fabTimes.groupId, id));
      await db.update(schema.fabTimes).set({ startedAt: new Date("2026-12-01T08:00:00Z") }).where(eq(schema.fabTimes.groupId, first.id));
      await applyPartChanges([a.id], { add: { doneProcess1: 1 } }, { memberId: member.id, via: "ui" });
      // Two more, picked together, and one of another material.
      expect(await takeFabParts(robot.id, [b.id, c.id], null)).not.toHaveProperty("error");
      expect(await takeFabParts(robot.id, [thick.id], [])).not.toHaveProperty("error");
      expect((await batchOf(b.id))!.id).toBe(first.id);
      expect((await batchOf(c.id))!.id).toBe(first.id);
      expect((await batchOf(thick.id))!.id).not.toBe(first.id);
      expect((await read(a.id)).doneProcess1).toBe(1);
      // One clock, from the first of them.
      expect((await run(first.id)).map((r) => r.startedAt?.toISOString())).toEqual(["2026-12-01T08:00:00.000Z"]);
      expect(await run((await batchOf(thick.id))!.id)).toHaveLength(1);
      // A batch with its own G-code stays apart; one handed over in Plan joins at the next look.
      const [g, h] = await db.insert(schema.partGroups).values([{ robotId: robot.id, name: `Coded ${tag}`, machine: "laser", madeBy: who.name }, { robotId: robot.id, name: `Handed ${tag}`, machine: "laser", madeBy: who.name, priority: "critical" as const }]).returning();
      await db.insert(schema.groupFiles).values({ groupId: g.id, r2Key: `t/${tag}`, filename: "a.nc", type: "gcode" });
      await db.insert(schema.groupMembers).values([{ groupId: g.id, partId: coded.id, keySnapshot: {} }, { groupId: h.id, partId: late.id, keySnapshot: {} }]);
      await applyPartChanges([coded.id, late.id], { status: "In Process 1", atProcess: true }, { memberId: member.id, via: "ui" });
      expect(await gatherMyBatches(robot.id)).not.toHaveProperty("error");
      expect((await batchOf(coded.id))!.id).toBe(g.id);
      expect((await batchOf(late.id))!.id).toBe(first.id);
      expect((await group(a.id)).priority).toBe("critical");
      expect(await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, h.id))).toHaveLength(0);
      who.name = me;
    });

    it("takes parts of several batches and loose ones together", async () => {
      const next = { ...row, addedProcesses: [{ ...cnc, qa: false }], doneProcess1: 2, designState: null, material: "5mm 7075" };
      const [p, q, l] = await db.insert(schema.parts).values([{ ...next, onshapeName: `Mix1 ${tag}` }, { ...next, onshapeName: `Mix2 ${tag}` }, { ...next, onshapeName: `Mix3 ${tag}` }]).returning();
      const olds = await db.insert(schema.partGroups).values([{ robotId: robot.id, name: `La ${tag}`, machine: "laser" }, { robotId: robot.id, name: `Lb ${tag}`, machine: "laser", priority: "high" as const }]).returning();
      await db.insert(schema.groupMembers).values([{ groupId: olds[0].id, partId: p.id, keySnapshot: {} }, { groupId: olds[1].id, partId: q.id, keySnapshot: {} }]);
      expect(await takeFabParts(robot.id, [p.id, q.id, l.id], [olds[0].id])).toHaveProperty("error");
      expect(await takeFabParts(robot.id, [p.id, q.id, l.id], olds.map((o) => o.id))).not.toHaveProperty("error");
      const ids = await Promise.all([p, q, l].map(async (x) => (await batchOf(x.id))!.id));
      expect(new Set(ids).size).toBe(1);
      expect((await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, ids[0])))[0]).toMatchObject({ machine: "cnc", priority: "high" });
    });

    it("takes a batch's parts on to their next machine, keeping the first one's count and priority", async () => {
      const next = { ...row, addedProcesses: [{ ...cnc, qa: false }], doneProcess1: 2, designState: null };
      const [p, q] = await db.insert(schema.parts).values([{ ...next, onshapeName: `On ${tag}` }, { ...next, onshapeName: `Too ${tag}` }]).returning();
      const [old] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: `Laser ${tag}`, machine: "laser", madeBy: "Noa", priority: "high" }).returning();
      await db.insert(schema.groupMembers).values([p, q].map((x) => ({ groupId: old.id, partId: x.id, keySnapshot: {} })));
      expect(await takeFabParts(robot.id, [p.id, q.id], null)).toHaveProperty("error");
      expect(await takeFabParts(robot.id, [p.id, q.id], old.id)).not.toHaveProperty("error");
      const batch = (await batchOf(p.id))!;
      expect(batch.machine).toBe("cnc");
      expect((await batchOf(q.id))!.id).toBe(batch.id);
      expect((await db.select().from(schema.partGroups).where(eq(schema.partGroups.id, batch.id)))[0]).toMatchObject({ madeBy: who.name, priority: "high" });
      const now = await read(p.id);
      expect(partStatusLabel(now)).toBe("In Process 2");
      expect(now.doneProcess1).toBe(2);
    });

    it("G-code marks the parts waiting at the batch's machine, at a later process too", async () => {
      const { finishUpload } = await import("@/app/(app)/files-actions");
      const at = { ...row, addedProcesses: [{ ...cnc, qa: false }] };
      const [later, fresh, elsewhere, busy] = await db.insert(schema.parts).values([
        { ...at, onshapeName: `Later ${tag}`, designState: null, doneProcess1: 2 },
        { ...at, onshapeName: `Fresh ${tag}`, process1: "cnc", addedProcesses: [], designState: "Not Started" },
        { ...at, onshapeName: `Elsewhere ${tag}`, designState: "Released" },
        { ...at, onshapeName: `Busy ${tag}`, designState: null, doneProcess1: 2, addedProcesses: [{ ...cnc, qa: false, done: 1 }] },
      ]).returning();
      const [group] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: `CNC ${tag}`, machine: "cnc" }).returning();
      await db.insert(schema.groupMembers).values([later, fresh, elsewhere, busy].map((x) => ({ groupId: group.id, partId: x.id, keySnapshot: {} })));
      expect(await finishUpload({ kind: "group", id: group.id }, "gcode", `groups/${group.id}/gcode/${randomUUID().slice(0, 8)}-a.nc`, "a.nc", "text/plain")).toEqual({});
      const now = await Promise.all([later, fresh, elsewhere, busy].map((x) => read(x.id)));
      expect(now.map((p) => computeStatus(p))).toEqual(["Gcoded", "Not Started", "Released", computeStatus(busy)]);
      expect(now[0].doneProcess1).toBe(2);
      expect(now[3].addedProcesses[0].done).toBe(1);
    });

    it("links a Bambu batch to its printer, and only to one of Bambu's", async () => {
      const [a, b] = await db
        .insert(schema.parts)
        .values(["Hub", "Cap"].map((n, i) => ({ systemId: system.id, material: "PLA", quantity: 1, process1: i ? "3d-markforged" : "3d-bambu", onshapeName: `${n} ${tag}`, designState: "Released" })))
        .returning();
      expect(await createFabBatch(robot.id, [a.id], "3d-bambu", undefined, undefined, { printer: "ender" })).toHaveProperty("error");
      expect(await createFabBatch(robot.id, [a.id], "3d-bambu", undefined, undefined, { printer: "h2d" })).not.toHaveProperty("error");
      const { id } = await batchOf(a.id);
      const printerNow = async () => (await db.select({ printer: schema.partGroups.printer }).from(schema.partGroups).where(eq(schema.partGroups.id, id)))[0].printer;
      expect(await printerNow()).toBe("h2d");
      expect(await updateGroup(id, { printer: "p2s" })).toEqual({});
      expect(await updateGroup(id, { printer: "ender" })).toHaveProperty("error");
      expect(await printerNow()).toBe("p2s");
      expect(await updateGroup(id, { printer: null })).toEqual({});
      expect(await printerNow()).toBeNull();
      // The Markforged's page is one printer: nothing to pick.
      expect(await createFabBatch(robot.id, [b.id], "3d-markforged", undefined, undefined, { printer: "h2d" })).toHaveProperty("error");
    });
  });
