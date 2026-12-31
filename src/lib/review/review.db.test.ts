// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("To Review (database): set TEST_DATABASE_URL", () => {});
else
  describe("To Review (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { applySuggestions, approveReviews, listAiLogs, listRobotReviews, logAiAction, okSetups, rejectReviews, setupFacts } = await import("./review");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Reviewer" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Review bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const [a, b] = await db
      .insert(schema.parts)
      .values([
        { systemId: system.id, onshapeName: "Side plate", classification: "cots" as const },
        { systemId: system.id, onshapeName: "Gusset", classification: "cots" as const, material: "2mm Poly" },
      ])
      .returning();
    const get = async (id: string) => (await db.select().from(schema.parts).where(eq(schema.parts.id, id)))[0];
    const ctx = { memberId: member.id, source: "ai" as const, via: "mcp" as const };

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("applies a suggestion and queues the part", async () => {
      const { batchId } = await applySuggestions(
        [
          { id: a.id, changes: { material: "3mm 6061-T6", process1: "cnc", classification: "inhouse" }, reason: "3 mm aluminum" },
          { id: b.id, changes: { material: "2mm Poly" }, reason: "unchanged" },
        ],
        ctx,
      );
      const part = await get(a.id);
      expect(part).toMatchObject({ material: "3mm 6061-T6", process1: "cnc", classification: "inhouse" });
      const reviews = await listRobotReviews(robot.id);
      expect(reviews.map((r) => r.partId)).toEqual([a.id]); // b didn't change
      expect(reviews[0].changes.material).toEqual({ from: null, to: "3mm 6061-T6" });
      expect(reviews[0].addedOverrides.sort()).toEqual(["material", "process1"]);
      expect(reviews[0].batchId).toBe(batchId);
      expect(reviews[0].memberName).toBe("Reviewer");
    });

    it("lists an AI action with what it changed and what still waits", async () => {
      const [r] = await listRobotReviews(robot.id);
      await logAiAction({ source: "ai", tool: "set_up_parts", memberId: member.id, batchId: r.batchId, parts: 1, summary: "Set up 1 part: 3 mm aluminum" });
      const [log] = await listAiLogs(5);
      expect(log).toMatchObject({ tool: "set_up_parts", source: "ai", memberName: "Reviewer", waiting: 1, parts: 1 });
      expect(log.changes.map((c) => c.field).sort()).toEqual(["classification", "material", "process1"]);
      expect(log.changes[0]).toMatchObject({ part: "Side plate", system: "Intake", robot: "Review bot" });
    });

    it("keeps the original values when a waiting part is suggested again", async () => {
      await applySuggestions([{ id: a.id, changes: { material: "4mm 6061-T6" }, reason: "4 mm" }], ctx);
      const [r] = await listRobotReviews(robot.id);
      expect(r.changes.material).toEqual({ from: null, to: "4mm 6061-T6" });
      expect(r.batchId).toBeTruthy();
      expect(r.changes.process1).toEqual({ from: null, to: "cnc" });
      expect(r.reason).toBe("4 mm");
    });

    it("rejects back to the old values, but keeps a field edited since", async () => {
      await applyPartChanges([a.id], { process1: "laser" }, { memberId: member.id, via: "ui" });
      const { rejected, keptEdits } = await rejectReviews([a.id], member.id);
      expect({ rejected, keptEdits }).toEqual({ rejected: 1, keptEdits: 1 });
      const part = await get(a.id);
      expect(part).toMatchObject({ material: null, process1: "laser", classification: "cots" });
      expect(part.overriddenFields).toEqual(["process1"]);
      expect(await listRobotReviews(robot.id)).toEqual([]);
    });

    it("never links a made part to a bought item auto-link guessed", async () => {
      const [bearing] = await db.insert(schema.inventoryItems).values({ name: `1/2" Hex Bearing ${randomUUID()}`, category: "bearings" }).returning();
      const [shaft, tube] = await db
        .insert(schema.parts)
        .values([
          { systemId: system.id, onshapeName: '1/2" Hex (1.878 in)', classification: "undefined" as const },
          { systemId: system.id, onshapeName: "Tube", classification: "inhouse" as const },
        ])
        .returning();
      const guess = { source: "rule" as const, changes: {}, pending: { inventoryItemId: bearing.id }, memberId: member.id };
      await db.insert(schema.partReviews).values([{ partId: shaft.id, ...guess }, { partId: tube.id, ...guess }]);
      await applySuggestions([{ id: shaft.id, changes: { classification: "inhouse", process1: "lathe" }, reason: "hex shaft" }], ctx);
      const [r] = await db.select().from(schema.partReviews).where(eq(schema.partReviews.partId, shaft.id));
      expect(r.pending).toEqual({});
      // One that was already waiting on an in-house part: Approve leaves it out.
      await approveReviews([shaft.id, tube.id], member.id);
      expect((await get(shaft.id)).inventoryItemId).toBeNull();
      expect((await get(tube.id)).inventoryItemId).toBeNull();
      await db.delete(schema.parts).where(eq(schema.parts.id, shaft.id));
      await db.delete(schema.parts).where(eq(schema.parts.id, tube.id));
      await db.delete(schema.inventoryItems).where(eq(schema.inventoryItems.id, bearing.id));
    });

    it("approves by keeping the change", async () => {
      await applySuggestions([{ id: b.id, changes: { process1: "laser" }, reason: "poly" }], { ...ctx, source: "rule", via: "ui" });
      expect(await approveReviews([b.id])).toBe(1);
      expect((await get(b.id)).process1).toBe("laser");
      expect(await listRobotReviews(robot.id)).toEqual([]);
    });

    it("sets alike parts up with one OK, and leaves one a colleague released meanwhile", async () => {
      const [one, two, gone] = await db
        .insert(schema.parts)
        .values(["Shaft 1", "Shaft 2", "Shaft 3"].map((onshapeName) => ({ systemId: system.id, onshapeName, classification: "undefined" as const })))
        .returning();
      // Nothing is set by looking.
      const facts = await setupFacts([one.id, two.id, gone.id]);
      expect(Object.keys(facts).sort()).toEqual([one.id, two.id, gone.id].sort());
      expect((await get(one.id)).classification).toBe("undefined");

      // One already waits with a suggestion: the member's OK answers it, with the member's own values.
      await applySuggestions([{ id: two.id, changes: { classification: "inhouse", material: "PLA", process1: "laser" }, reason: "a guess" }], { ...ctx, source: "rule", via: "ui" });
      await applyPartChanges([gone.id], { classification: "inhouse", material: "7075", process1: "cnc", status: "Released" }, { memberId: member.id, via: "ui" });
      const changes = { classification: "inhouse" as const, material: "7075-T6", inventoryItemId: null, process1: "lathe", addedProcesses: [{ machine: "cnc", qa: false }] };
      const r = await okSetups([one.id, two.id, gone.id].map((id) => ({ id, changes })), member.id);
      expect({ done: [...r.done].sort(), left: r.left }).toEqual({ done: [one.id, two.id].sort(), left: 1 });
      for (const id of [one.id, two.id]) expect(await get(id)).toMatchObject({ classification: "inhouse", material: "7075-T6", process1: "lathe", addedProcesses: [{ machine: "cnc" }] });
      expect((await get(gone.id)).process1).toBe("cnc");
      expect(await listRobotReviews(robot.id)).toEqual([]);
      // Pressed twice: nothing is left to do.
      expect((await okSetups([{ id: one.id, changes }], member.id)).done).toEqual([]);
    });
  });
