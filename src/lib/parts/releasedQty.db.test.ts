// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A released part's status counts against the quantity it was released at, the same as its To Fab
// card, until it is released again (Harel, 2026-12-16): CAD changing the quantity after release
// neither reopens a finished part nor finishes one early, and "+" can't send it back.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("released quantity (database): set TEST_DATABASE_URL", () => {});
else
  describe("released quantity (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyEachPartChanges } = await import("./apply");
    const { applyBomRows } = await import("@/lib/sync/applyBom");
    const { partKey } = await import("@/lib/onshape/bom");
    const { computeStatus, isDone } = await import("@/lib/status");
    const { statusBreakdown, processBreakdown } = await import("@/lib/stats");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Release Tester" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Release bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const DID = "d".repeat(24);

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const ctx = { memberId: member.id, via: "ui" as const };
    const read = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const edit = (id: string, changes: Parameters<typeof applyEachPartChanges>[0][number]["changes"]) => applyEachPartChanges([{ id, changes }], ctx);

    // A laser part at quantity 4, released to fab (which locks 4).
    async function releasedPart(name: string) {
      const [p] = await db
        .insert(schema.parts)
        .values({ systemId: system.id, sourceDid: DID, sourceEid: "e", onshapePartId: name, onshapeName: name, classification: "inhouse", quantity: 4, process1: "laser" })
        .returning();
      await edit(p.id, { status: "Released" });
      expect((await read(p.id)).releasedSnapshot?.quantity).toBe(4);
      return p.id;
    }

    // CAD's new quantity for the part, as Update BOM / a version commit writes it.
    async function cadQuantity(id: string, quantity: number) {
      const p = await read(id);
      await db.transaction((tx) =>
        applyBomRows(
          tx,
          system.id,
          [{ sourceDid: DID, sourceWid: null, sourceWvm: null, sourceEid: "e", onshapePartId: p.onshapePartId!, onshapeName: p.onshapeName!, partNumber: null, description: null, material: null, onshapeMaterial: null, quantity, process1: "laser", process2: null }],
          { memberId: member.id, batchId: randomUUID(), only: new Set([partKey({ sourceDid: DID, sourceEid: "e", onshapePartId: p.onshapePartId, onshapeName: p.onshapeName })]) },
        ),
      );
      const after = await read(id);
      expect(after.quantity).toBe(quantity);
      return after;
    }

    it("keeps a part finished through its counts finished when CAD raises the quantity, and + can't reopen it", async () => {
      const id = await releasedPart("raise-counted");
      await edit(id, { add: { doneProcess1: 4 } });
      expect(computeStatus(await read(id))).toBe("Ready for QA");

      const raised = await cadQuantity(id, 6);
      expect(computeStatus(raised)).toBe("Ready for QA");
      expect(isDone(raised)).toBe(true);
      expect(raised.doneProcess1).toBe(4);
      expect(raised.note).toContain("2 more to make (4 already made; release it again");

      await edit(id, { add: { doneProcess1: 1 } });
      const plus = await read(id);
      expect(plus.doneProcess1).toBe(4);
      expect(computeStatus(plus)).toBe("Ready for QA");

      // Completion and the per-machine bars agree with the card.
      expect(statusBreakdown([plus]).done).toBe(1);
      expect(processBreakdown([plus])[0]).toMatchObject({ id: "laser", done: 1 });
    });

    it("keeps an In Stock part In Stock when CAD raises the quantity", async () => {
      const id = await releasedPart("raise-stock");
      await edit(id, { add: { doneProcess1: 4 } });
      await edit(id, { status: "In Stock" });
      const raised = await cadQuantity(id, 7);
      expect(computeStatus(raised)).toBe("In Stock");
      expect(raised.doneProcess1).toBe(0);
      expect(raised.note).toContain("3 more to make");
    });

    it("keeps counting to the released quantity when CAD lowers it", async () => {
      const id = await releasedPart("lower");
      await edit(id, { add: { doneProcess1: 2 } });
      const lowered = await cadQuantity(id, 3);
      expect(computeStatus(lowered)).toBe("In Process 1");
      await edit(id, { add: { doneProcess1: 1 } });
      expect(computeStatus(await read(id))).toBe("In Process 1"); // 3 of 4
      await edit(id, { add: { doneProcess1: 1 } });
      const done = await read(id);
      expect(done.doneProcess1).toBe(4);
      expect(computeStatus(done)).toBe("Ready for QA");

      // A finished part stays finished when CAD lowers it further.
      expect(computeStatus(await cadQuantity(id, 2))).toBe("Ready for QA");
    });

    it("moves to the live quantity when the part is released again", async () => {
      const id = await releasedPart("re-release");
      await edit(id, { add: { doneProcess1: 4 } });
      await cadQuantity(id, 6);
      await edit(id, { status: "Released" });
      const again = await read(id);
      expect(again.releasedSnapshot?.quantity).toBe(6);
      // The 4 made stay counted: only the 2 more are left (2026-12-28).
      expect([computeStatus(again), again.doneProcess1]).toEqual(["Released", 4]);
      await edit(id, { add: { doneProcess1: 1 } });
      expect(computeStatus(await read(id))).toBe("In Process 1"); // 5 of 6
      await edit(id, { add: { doneProcess1: 1 } });
      expect(computeStatus(await read(id))).toBe("Ready for QA");
    });

    // A mis-tap in Shop Fab isn't a release: only Release and Update move the lock (Harel, 2026-12-25).
    it("keeps the released state when − goes to 0 or a batch is put back", async () => {
      const { fabCounts } = await import("@/lib/fab");
      const minus = await releasedPart("minus");
      await cadQuantity(minus, 6);
      await edit(minus, { add: { doneProcess1: 1 } });
      await edit(minus, fabCounts(await read(minus)).takeBack!);
      const back = await releasedPart("put-back");
      await edit(back, { status: "In Process 1", atProcess: true });
      await cadQuantity(back, 6);
      await edit(back, { status: "Released", atProcess: true, keepLock: true });
      for (const id of [minus, back]) {
        const p = await read(id);
        expect([computeStatus(p), p.doneProcess1, p.releasedSnapshot?.quantity]).toEqual(["Released", 0, 4]);
      }
      // Never released before: there is no state to keep, so it's locked now.
      const [fresh] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "fresh", classification: "inhouse", quantity: 3, process1: "laser", isManual: true }).returning();
      await edit(fresh.id, { status: "Released", keepLock: true });
      expect((await read(fresh.id)).releasedSnapshot?.quantity).toBe(3);
    });

    it("makes only the rest of a part on the shelf that CAD wants more of", async () => {
      const { amountsToMake } = await import("@/lib/qa/qa");
      const { updateFab } = await import("@/lib/versions/fabUpdate");
      const toMake = async (id: string) => (await amountsToMake(null, [await read(id)])).get(id);
      const onShelf = async (name: string, quantity: number, sig?: string) => {
        const id = await releasedPart(name);
        if (sig) await db.update(schema.parts).set({ shapeSig: "old", releasedSnapshot: { ...(await read(id)).releasedSnapshot!, shapeSig: "old" } }).where(eq(schema.parts.id, id));
        await edit(id, { add: { doneProcess1: 4 } });
        await edit(id, { status: "In Stock" });
        await cadQuantity(id, quantity);
        if (sig) await db.update(schema.parts).set({ shapeSig: sig }).where(eq(schema.parts.id, id));
        return id;
      };
      const released = await onShelf("more-release", 6);
      await edit(released, { status: "Released" });
      const updated = await onShelf("more-update", 6);
      expect(await updateFab(updated, member.id)).toEqual({});
      const good = await onShelf("more-good", 6, "new");
      expect(await updateFab(good, member.id, { via: "shop_fab" })).toEqual({ ask: 4 });
      expect(await updateFab(good, member.id, { via: "shop_fab", pieces: "good" })).toEqual({});
      for (const id of [released, updated, good]) {
        const p = await read(id);
        expect([computeStatus(p), p.doneProcess1, p.releasedSnapshot?.quantity, await toMake(id)]).toEqual(["Released", 4, 6, 2]);
        await edit(id, { add: { doneProcess1: 1 } });
        expect([computeStatus(await read(id)), await toMake(id)]).toEqual(["In Process 1", 2]);
        await edit(id, { add: { doneProcess1: 1 } });
        expect(computeStatus(await read(id))).toBe("Ready for QA");
      }
      const via = await db.select({ via: schema.partReleases.via }).from(schema.partReleases).where(eq(schema.partReleases.partId, good));
      expect(via.map((r) => r.via)).toContain("shop_fab");

      // Released by hand at a new shape, or with nothing more to make: from the start, as before.
      for (const id of [await onShelf("new-shape", 6, "new"), await onShelf("same-amount", 4)]) {
        await edit(id, { status: "Released" });
        const p = await read(id);
        expect([computeStatus(p), p.doneProcess1, await toMake(id)]).toEqual(["Released", 0, p.quantity]);
      }

      // Undo puts it back on the shelf at the old amount.
      const undone = await onShelf("more-undo", 6);
      const r = await edit(undone, { status: "Released" });
      const { applyUndo, planUndo } = await import("./undo");
      await applyUndo((await planUndo(r.batchId))!.reverts, member.id, "ui", [r.batchId]);
      const back = await read(undone);
      expect([computeStatus(back), back.doneProcess1, back.releasedSnapshot?.quantity]).toEqual(["In Stock", 0, 4]);
    });

    it("reads the same status from the status columns alone", async () => {
      const { releasedQuantity } = await import("./released");
      const id = await releasedPart("columns");
      await edit(id, { add: { doneProcess1: 4 } });
      await cadQuantity(id, 9);
      const [cols] = await db
        .select({
          classification: schema.parts.classification,
          quantity: schema.parts.quantity,
          releasedQuantity,
          designState: schema.parts.designState,
          process1: schema.parts.process1,
          doneProcess1: schema.parts.doneProcess1,
          addedProcesses: schema.parts.addedProcesses,
          qaHeld: schema.parts.qaHeld,
          cotsQa: schema.parts.cotsQa,
        })
        .from(schema.parts)
        .where(eq(schema.parts.id, id));
      expect(cols.releasedQuantity).toBe(4);
      expect(computeStatus(cols)).toBe(computeStatus(await read(id)));
      expect(computeStatus(cols)).toBe("Ready for QA");
    });
  });
