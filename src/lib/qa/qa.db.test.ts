// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("QA checklists (database): set TEST_DATABASE_URL", () => {});
else
  describe("QA checklists (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { amountsToMake, lastQaFails, loadPartQa, submitQa, withQaFails } = await import("./qa");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { applyUndo, planUndo } = await import("@/lib/parts/undo");
    const { computeStatus } = await import("@/lib/status");

    const tag = randomUUID().slice(0, 6);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `qa-${tag}@t.org`, name: "Checker" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `QA bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const ready = { systemId: system.id, classification: "inhouse" as const, process1: "laser", quantity: 2, doneProcess1: 2 };
    const [plate, other] = await db.insert(schema.parts).values([{ ...ready, onshapeName: "Plate" }, { ...ready, onshapeName: "Other" }]).returning();
    const lines = await db
      .insert(schema.qaChecklistItems)
      .values([
        { text: `Deburred ${tag}`, rule: { type: "made" as const, machines: ["laser"] }, position: 1000 },
        { text: `Right part ${tag}`, rule: { type: "cots" as const }, position: 1001 },
      ])
      .returning();
    const [own] = await db.insert(schema.partQaItems).values({ partId: plate.id, text: "Hole spacing" }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.qaChecklistItems).where(inArray(schema.qaChecklistItems.id, lines.map((l) => l.id)));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const status = async (id: string) => computeStatus((await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0]);
    // Other tests' team lines may be in the list too: answer every line the part has.
    const { answerFor } = await import("./checklist");
    const allPass = async (id: string) => Object.fromEntries((await loadPartQa(id))!.lines.map((l) => [l.key, answerFor(l, true)]));

    it("lists the team's lines its rules pick and the part's own", async () => {
      const qa = await loadPartQa(plate.id);
      expect(qa?.waiting).toBe(true);
      expect(qa?.stage).toBe("final");
      const keys = qa!.lines.map((l) => l.key);
      expect(keys).toContain(`t:${lines[0].id}`);
      expect(keys).not.toContain(`t:${lines[1].id}`);
      expect(keys).toContain(`p:${own.id}`);
    });

    it("approves only when every line passed, then moves the part on", async () => {
      expect(await submitQa(plate.id, { [`t:${lines[0].id}`]: { pass: true } }, "approved", null, member.id)).toMatchObject({ error: expect.any(String) });
      expect(await status(plate.id)).toBe("Ready for QA");
      const answers = await allPass(plate.id);
      expect(await submitQa(plate.id, answers, "approved", null, member.id)).toHaveProperty("batchId");
      expect(await status(plate.id)).toBe("In Stock");
      const [check] = await db.select().from(schema.qaChecks).where(eq(schema.qaChecks.partId, plate.id));
      expect(check).toMatchObject({ outcome: "approved", stage: "final", memberId: member.id });
      expect(check.items.find((i) => i.key === `p:${own.id}`)).toMatchObject({ pass: true });
      expect(await submitQa(plate.id, answers, "approved", null, member.id)).toEqual({ error: "This part isn't waiting for QA any more." });
    });

    it("a prototype's part is asked one thing, whatever the team's list and its own lines say", async () => {
      const [season] = await db.insert(schema.robots).values({ name: `Prototypes ${tag}`, year: 2027, kind: "prototypes" }).returning();
      try {
        const [proto] = await db.insert(schema.systems).values({ robotId: season.id, name: "Claw" }).returning();
        const [p, q] = await db.insert(schema.parts).values([{ ...ready, systemId: proto.id, onshapeName: "Finger" }, { ...ready, systemId: proto.id, onshapeName: "Palm" }]).returning();
        await db.insert(schema.partQaItems).values({ partId: p.id, text: "Hole spacing" });
        expect(await loadPartQa(p.id)).toMatchObject({ waiting: true, quick: true, off: [], lines: [{ key: "proto:good", text: "Good enough to test" }] });
        expect((await loadPartQa(plate.id))!.quick).toBe(false);
        // Still an answer the server asks for.
        expect(await submitQa(p.id, {}, "approved", null, member.id)).toMatchObject({ error: expect.any(String) });
        expect(await submitQa(p.id, await allPass(p.id), "approved", null, member.id)).toHaveProperty("batchId");
        expect(await status(p.id)).toBe("In Stock");
        // A fail is as everywhere: it says why, and how many.
        expect(await submitQa(q.id, {}, "Reproduction", null, member.id)).toMatchObject({ error: expect.any(String) });
        expect(await submitQa(q.id, {}, "Reproduction", "Too short", member.id, 1)).toHaveProperty("batchId");
        expect((await lastQaFails([q.id])).get(q.id)).toMatchObject({ note: "Too short", pieces: { failed: 1, of: 2 } });
      } finally {
        await db.delete(schema.robots).where(eq(schema.robots.id, season.id));
      }
    });

    it("a Pass is for the line as it read: one changed since is checked again", async () => {
      const [p] = await db.insert(schema.parts).values({ ...ready, onshapeName: "Changing" }).returning();
      const [mine] = await db.insert(schema.partQaItems).values({ partId: p.id, text: "Slot 8 wide" }).returning();
      const answers = await allPass(p.id);
      await db.update(schema.partQaItems).set({ text: "Slot 10 wide" }).where(eq(schema.partQaItems.id, mine.id));
      expect(await submitQa(p.id, answers, "approved", null, member.id)).toEqual({ error: '"Slot 10 wide" changed since you checked it. Check it again.' });
      expect(await status(p.id)).toBe("Ready for QA");
      expect(await submitQa(p.id, await allPass(p.id), "approved", null, member.id)).toHaveProperty("batchId");
    });

    it("Claude's lines count at once, and approving the part confirms them (Harel, 2026-12-27)", async () => {
      const { planClaudeLines, saveClaudeLines, qaForClaude } = await import("./claude");
      const [p] = await db.insert(schema.parts).values({ ...ready, onshapeName: "With Claude", shapeSig: "A" }).returning();
      const row = async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, p.id)))[0];
      const write = (add: { text: string; why: string }[], takeOff: { key: string; why: string }[] = []) =>
        db.transaction((tx) => saveClaudeLines(tx, [{ partId: p.id, add, takeOff }], { memberId: member.id, aiName: "Claude Test" }));
      const why = "It matters";
      const team = `t:${lines[0].id}`;
      const [ours] = await db.insert(schema.partQaItems).values({ partId: p.id, text: "Ours" }).returning();

      expect(await planClaudeLines(p, { add: [{ text: "x", why, place: ["note:gone"] }], takeOff: [] })).toHaveProperty("error");
      expect(await planClaudeLines(p, { add: [], takeOff: [{ key: `p:${ours.id}`, why }] })).toHaveProperty("error");
      expect(await planClaudeLines(p, { add: [], takeOff: [{ key: team, why }] })).toMatchObject({ takeOff: [{ text: `Deburred ${tag}` }] });
      await write([{ text: "First try", why }], [{ key: team, why }]);
      await write([{ text: "Screw goes in", why }], [{ key: team, why }]);
      const mine = async () => (await loadPartQa(p.id))!;
      expect((await mine()).own.map((o) => o.text)).toEqual(["Ours", "Screw goes in"]);
      expect((await mine()).lines.map((l) => l.key)).not.toContain(team);
      expect((await mine()).off.map((o) => o.key)).toEqual([team]);
      expect((await qaForClaude(p)).taken_off).toHaveLength(1);

      // For another shape: said on the line, and what was taken off is asked again.
      await db.update(schema.parts).set({ shapeSig: "B" }).where(eq(schema.parts.id, p.id));
      expect((await mine()).own[1].ai).toMatchObject({ name: "Claude Test", old: true });
      expect((await mine()).lines.map((l) => l.key)).toContain(team);
      await db.update(schema.parts).set({ shapeSig: "A" }).where(eq(schema.parts.id, p.id));

      // Its line has to pass like any other.
      const claude = `p:${(await mine()).own[1].id}`;
      const answers = await allPass(p.id);
      expect(await submitQa(p.id, { ...answers, [claude]: { ...answers[claude], pass: false } }, "approved", null, member.id)).toHaveProperty("error");
      expect(await submitQa(p.id, answers, "approved", null, member.id)).toHaveProperty("batchId");
      // Confirmed: writing again keeps it, and doesn't add it twice.
      await write([{ text: "screw goes in", why }, { text: "Another", why }]);
      expect((await mine()).own.map((o) => o.text)).toEqual(["Ours", "Screw goes in", "Another"]);
      expect((await mine()).off).toHaveLength(1);
      // Put back by a member: Claude can't take it off again.
      await db.update(schema.partQaOff).set({ putBackAt: new Date() }).where(eq(schema.partQaOff.partId, p.id));
      expect((await mine()).lines.map((l) => l.key)).toContain(team);
      expect(await planClaudeLines(await row(), { add: [], takeOff: [{ key: team, why }] })).toHaveProperty("error");
      await write([], [{ key: team, why }]);
      expect((await mine()).off).toEqual([]);
    });

    it("nothing but the checklist approves a QA", async () => {
      const { QA_IN_CHECKLIST, statusChangeDeniedFor } = await import("@/lib/mode");
      for (const mode of ["edit", "cad", "build"] as const) {
        expect(await statusChangeDeniedFor(mode, [other.id], { qa: "approve" } as Parameters<typeof statusChangeDeniedFor>[2])).toBe(QA_IN_CHECKLIST);
        expect(await statusChangeDeniedFor(mode, [other.id], { qa: "approve", status: "In Stock" } as Parameters<typeof statusChangeDeniedFor>[2])).toBe(QA_IN_CHECKLIST);
      }
      expect(await status(other.id)).toBe("Ready for QA");
    });

    it("a failed QA needs a reason and sends the part where the checker says", async () => {
      expect(await submitQa(other.id, {}, "Secondary Production", " ", member.id)).toMatchObject({ error: expect.any(String) });
      expect(await submitQa(other.id, { [`t:${lines[0].id}`]: { pass: false, seen: `Deburred ${tag}` } }, "Secondary Production", "Burrs on the edge", member.id, undefined, "qa/photos/00000000-0000-4000-8000-000000000000.jpg")).toHaveProperty("batchId");
      expect(await status(other.id)).toBe("Secondary Production");
      const { desc } = await import("drizzle-orm");
      const [row] = await db.select({ photo: schema.qaChecks.photoKey }).from(schema.qaChecks).where(eq(schema.qaChecks.partId, other.id)).orderBy(desc(schema.qaChecks.createdAt)).limit(1);
      expect(row.photo).toBe("qa/photos/00000000-0000-4000-8000-000000000000.jpg");
      const qa = await loadPartQa(other.id);
      expect(qa?.waiting).toBe(false);
      expect(qa?.last[0]).toMatchObject({ outcome: "Secondary Production", by: "Checker", note: "Burrs on the edge" });
      // The migrations' starter lines are on the list too, unanswered, so failed as well.
      expect(qa?.last[0].failed).toContain(`Deburred ${tag}`);
    });

    it("gives Shop Fab each part's newest failed QA, not an approved one", async () => {
      const fails = await lastQaFails([other.id, plate.id]);
      expect([...fails.keys()]).toEqual([other.id]);
      expect(fails.get(other.id)).toMatchObject({ by: "Checker", note: "Burrs on the edge" });
      expect(fails.get(other.id)!.failed.map((f) => f.text)).toContain(`Deburred ${tag}`);
      expect(await lastQaFails([])).toEqual(new Map());
    });

    it("fails only some of the pieces: the good ones stay counted at the version they were made at", async () => {
      const [p] = await db.insert(schema.parts).values({ ...ready, onshapeName: "Ten", quantity: 10, doneProcess1: 10 }).returning();
      const { round } = (await loadPartQa(p.id))!;
      expect((await loadPartQa(p.id))!.round).toBe(round);
      expect(await submitQa(p.id, {}, "Reproduction", "Cracked", member.id, 11)).toMatchObject({ error: expect.any(String) });
      expect(await submitQa(p.id, {}, "Secondary Production", "Cracked", member.id, 3)).toMatchObject({ error: expect.any(String) });
      expect(await submitQa(p.id, {}, "Reproduction", "Cracked", member.id, 3)).toHaveProperty("batchId");
      const [now] = await db.select().from(schema.parts).where(eq(schema.parts.id, p.id));
      expect(now).toMatchObject({ doneProcess1: 7, releasedSnapshot: null });
      expect(computeStatus(now)).toBe("Reproduction");
      expect((await loadPartQa(p.id))!.last[0]).toMatchObject({ outcome: "Reproduction", pieces: { failed: 3, of: 10 } });
      expect((await withQaFails([now]))[0].qaFail).toMatchObject({ note: "Cracked", pieces: { failed: 3, of: 10 } });
      // Made again just as it was: still another QA, so answers kept on a phone don't come back.
      await db.update(schema.parts).set({ doneProcess1: p.doneProcess1, designState: p.designState, releasedSnapshot: p.releasedSnapshot, stageAt: p.stageAt }).where(eq(schema.parts.id, p.id));
      const again = (await loadPartQa(p.id))!;
      expect(again.waiting).toBe(true);
      expect(again.round).not.toBe(round);
      // Failing all of them locks the newest version, as sending it to Reproduction always did.
      expect(await submitQa(other.id, {}, "Reproduction", "x", member.id)).toEqual({ error: "This part isn't waiting for QA any more." });
    });

    it("a remake keeps the version its good pieces were made at, and leaves the pack it was sent in", async () => {
      const add = async (over: object) => (await db.insert(schema.parts).values({ ...ready, onshapeName: "Remade", quantity: 10, doneProcess1: 0, shapeSig: "OLD", ...over }).returning())[0];
      const now = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
      const set = (id: string, changes: Parameters<typeof applyPartChanges>[1]) => applyPartChanges([id], changes, { memberId: member.id, via: "ui" });
      const p = await add({});
      await set(p.id, { status: "Released" });
      await set(p.id, { add: { doneProcess1: 10 } });
      await submitQa(p.id, {}, "Reproduction", "Cracked", member.id, 3);
      await db.update(schema.parts).set({ shapeSig: "NEW", quantity: 12 }).where(eq(schema.parts.id, p.id)); // CAD moved on
      await set(p.id, { status: "Released", atProcess: true });
      expect(await now(p.id)).toMatchObject({ doneProcess1: 7, releasedSnapshot: { shapeSig: "OLD", quantity: 10 } });
      expect((await amountsToMake("laser", [await now(p.id)])).get(p.id)).toBe(3);
      // Every piece again: the newest one.
      await set(p.id, { status: "Reproduction" });
      expect(await now(p.id)).toMatchObject({ doneProcess1: 0, releasedSnapshot: { shapeSig: "NEW", quantity: 12 } });

      // Zivudim, then the CNC here: failed at the last QA, it goes to Zivudim again in a new pack.
      const f = await add({ process1: "zivudim", doneProcess1: 10, addedProcesses: [{ machine: "cnc", done: 10, qa: false, qaDone: true }] });
      const [pack] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Zivudim 1/12", machine: "zivudim" }).returning();
      await db.insert(schema.groupMembers).values({ groupId: pack.id, partId: f.id, keySnapshot: {} });
      await submitQa(f.id, {}, "Reproduction", "Cracked", member.id, 3);
      expect(await db.select().from(schema.groupMembers).where(eq(schema.groupMembers.partId, f.id))).toEqual([]);
    });

    it("a bought part's failed pieces leave the shelf and are ordered again; Undo brings both back", async () => {
      const [item] = await db.insert(schema.inventoryItems).values({ name: `Bearing ${tag}`, inStock: 0 }).returning();
      const [p] = await db.insert(schema.parts).values({ systemId: system.id, classification: "cots", onshapeName: "Bearing", quantity: 10, designState: "In Route", orderQty: 10, inventoryItemId: item.id }).returning();
      const stock = async () => (await db.select().from(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id)))[0].inStock;
      const now = async () => (await db.select().from(schema.parts).where(eq(schema.parts.id, p.id)))[0];
      await applyPartChanges([p.id], { status: "In Stock" }, { memberId: member.id, via: "ui" });
      expect(await stock()).toBe(10);
      expect(computeStatus(await now())).toBe("Ready for QA");
      // The order that came stays in Order History, through the fail and its undo.
      const cards = async () => (await db.select().from(schema.cotsOrderHistory).where(eq(schema.cotsOrderHistory.partId, p.id))).map((c) => [c.quantity, !!c.arrivedAt]);
      expect(await cards()).toEqual([[10, true]]);
      expect(await submitQa(p.id, {}, "Reproduction", "Rusty", member.id, 3)).toMatchObject({ error: expect.any(String) });
      const r = await submitQa(p.id, {}, "In Order List", "Rusty", member.id, 3);
      expect(await stock()).toBe(7);
      expect(await cards()).toEqual([[10, true]]);
      expect(await now()).toMatchObject({ designState: "In Order List", cotsQa: false, orderQty: 3, note: "QA: 3 of 10 failed: Rusty" });
      const undo = await planUndo((r as { batchId: string }).batchId);
      await applyUndo(undo!.reverts, member.id, "ui", undo!.batches);
      expect(await stock()).toBe(10);
      expect(computeStatus(await now())).toBe("Ready for QA");
      expect(await cards()).toEqual([[10, true]]);
      await db.delete(schema.cotsOrderHistory).where(eq(schema.cotsOrderHistory.partId, p.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, item.id));
    });
  });
