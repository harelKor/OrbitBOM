// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A batch's start and finish come from the edits people make (plan/fab-time-estimates.md).
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

const who = vi.hoisted(() => ({ id: "", name: "Fab Timer", isAdmin: true, team: null }));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
vi.mock("@/lib/mode", () => ({ DENIED: {}, requireCapability: async () => who, statusChangeDenied: async () => null, statusChangeDeniedFor: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Fab batch times (database): set TEST_DATABASE_URL", () => {});
else
  describe("Fab batch times (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET ??= "test secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { applyPartChanges } = await import("@/lib/parts/apply");
    const { applyUndo, planUndo } = await import("@/lib/parts/undo");
    const { createFabBatch, moveToFabBatch } = await import("@/app/(app)/groups/actions");
    const { callTool } = await import("@/lib/mcp/tools");

    const tag = randomUUID().slice(0, 8);
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: who.name, isAdmin: true }).returning();
    who.id = member.id;
    const [robot] = await db.insert(schema.robots).values({ name: `Time bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    const cut = { mm: 1000, t: 6, holes: [[5, 4]] as [number, number][], cutouts: 0, clearedCm3: 0 };
    afterAll(async () => {
      await db.delete(schema.fabTimes).where(eq(schema.fabTimes.stock, `6mm ${tag}`));
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const batch = async (n: number) => {
      const made = await db
        .insert(schema.parts)
        .values(Array.from({ length: n }, (_, i) => ({ systemId: system.id, onshapeName: `Plate ${tag} ${i}`, material: `6mm ${tag}`, quantity: 2, process1: "cnc", designState: "Released", geometry: { cut } })))
        .returning();
      const ids = made.map((p) => p.id);
      expect(await createFabBatch(robot.id, ids, "cnc")).not.toHaveProperty("error");
      const [g] = await db.select({ id: schema.groupMembers.groupId }).from(schema.groupMembers).where(eq(schema.groupMembers.partId, ids[0]));
      return { ids, id: g.id };
    };
    const time = async (id: string) => (await db.select().from(schema.fabTimes).where(eq(schema.fabTimes.groupId, id)))[0];
    const ctx = { memberId: member.id, via: "ui" as const };
    const ask = (name: string, args: object) => callTool(name, args, { member: member as never }) as Promise<Record<string, never>>;

    it("starts with In process, not with G-code, and finishes with the last part", async () => {
      const b = await batch(2);
      await applyPartChanges(b.ids, { status: "Gcoded" }, ctx);
      expect(await time(b.id)).toBeUndefined();
      const start = await applyPartChanges(b.ids, { status: "In Process 1", atProcess: true }, ctx);
      expect(await time(b.id)).toMatchObject({ machine: "cnc", stock: `6mm ${tag}`, pieces: 4, finishedAt: null });
      // A mis-tap undone leaves no clock.
      await applyUndo((await planUndo(start.batchId))!.reverts, member.id, "ui");
      expect(await time(b.id)).toBeUndefined();
      await applyPartChanges(b.ids, { status: "In Process 1", atProcess: true }, ctx);
      await applyPartChanges([b.ids[0]], { add: { doneProcess1: 2 } }, ctx);
      expect((await time(b.id)).finishedAt).toBeNull();
      await applyPartChanges([b.ids[1]], { add: { doneProcess1: 2 } }, ctx);
      const t = await time(b.id);
      expect(t.finishedAt).not.toBeNull();
      expect(t.work).toEqual(b.ids.map((partId) => ({ partId, qty: 2, cut })).sort((x, y) => t.work.findIndex((w) => w.partId === x.partId) - t.work.findIndex((w) => w.partId === y.partId)));
      // Deleting the batch keeps what it taught.
      await db.delete(schema.partGroups).where(eq(schema.partGroups.id, b.id));
      expect((await db.select().from(schema.fabTimes).where(eq(schema.fabTimes.id, t.id)))[0]).toMatchObject({ groupId: null, pieces: 4 });
    });

    it("two phones finishing the last two parts at once give one finish", async () => {
      const b = await batch(2);
      await applyPartChanges(b.ids, { status: "In Process 1", atProcess: true }, ctx);
      await Promise.all(b.ids.map((id) => applyPartChanges([id], { add: { doneProcess1: 2 } }, ctx)));
      expect((await time(b.id)).finishedAt).not.toBeNull();
    });

    it("moving parts between batches while others tick them never deadlocks", async () => {
      const [a, b] = [await batch(3), await batch(1)];
      await applyPartChanges(a.ids, { status: "In Process 1", atProcess: true }, ctx);
      for (let i = 0; i < 10; i++) {
        const [from, to] = i % 2 ? [b.id, a.id] : [a.id, b.id];
        const [moved] = await Promise.all([
          moveToFabBatch(to, [a.ids[0]], from, "In Process 1"),
          applyPartChanges(a.ids, { add: { doneProcess1: i % 2 ? -1 : 1 } }, ctx),
          applyPartChanges([...a.ids].reverse(), { status: "In Process 1", atProcess: true }, ctx),
        ]);
        // Its only counted piece was taken back a moment before: it reads Not Started, so it stays put.
        if (moved.error) expect(moved.error).toContain("not released yet");
      }
      await db.delete(schema.parts).where(inArray(schema.parts.id, [...a.ids, ...b.ids])); // the next test counts what waits
    });

    it("Claude reads the queue and the times, and corrects one", async () => {
      const b = await batch(1);
      const waiting = await ask("get_fab_work", { machine: "CNC", robot_id: robot.id });
      expect(waiting).toMatchObject({ machine: "CNC", waiting: { parts: 1, pieces: 2, plate_cut: [{ thickness_mm: 6, cut_m: 2 }] }, from_past_batches: { hours: null } });
      expect(await ask("get_fab_work", { batch_id: b.id })).toMatchObject({ batch: { time: null, gcode: null } });
      const args = { batch_id: b.id, minutes: 45, ai_name: "Test" };
      const { confirm_token } = await ask("set_fab_time", args);
      await ask("set_fab_time", { ...args, confirm_token });
      expect(await time(b.id)).toMatchObject({ minutes: 45, pieces: 2, startedAt: null });
      expect(await ask("get_fab_work", { batch_id: b.id })).toMatchObject({ batch: { time: { minutes: 45, minutes_from: "a member", learned_from: true } }, pace: [{ from_batches: 1, enough_to_trust: false }] });
      await expect(ask("get_fab_work", { machine: "Bambu" })).rejects.toThrow("isn't a shop machine");
    });
  });
