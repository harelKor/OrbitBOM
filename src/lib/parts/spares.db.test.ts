// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("spares and assembly (database): set TEST_DATABASE_URL", () => {});
else
  describe("spares and assembly (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyPartChanges } = await import("./apply");
    const { fabricateSpare } = await import("./spares");
    const { planUndo, applyUndoIn } = await import("./undo");

    const [robot] = await db.insert(schema.robots).values({ name: `Spare bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const [part] = await db
      .insert(schema.parts)
      .values({ systemId: system.id, onshapeName: "Plate", partNumber: "1690-27-421-01", classification: "inhouse", process1: "laser", quantity: 4, designState: "In Stock", spareQty: 2 })
      .returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
    });

    it("releases one spare copy of an in-stock part, with the spares it needs", async () => {
      const made = await fabricateSpare(part.id, null);
      expect("spareId" in made).toBe(true);
      if (!("spareId" in made)) return;
      const [copy] = await db.select().from(schema.parts).where(eq(schema.parts.id, made.spareId));
      expect(copy).toMatchObject({ spareOf: part.id, isManual: true, quantity: 2, designState: "Released", process1: "laser", partNumber: "1690-27-421-01", spareQty: 0, inRobot: 0 });
      expect(copy.releasedSnapshot?.status).toBe("Released");
      const [original] = await db.select().from(schema.parts).where(eq(schema.parts.id, part.id));
      expect(original.designState).toBe("In Stock");
      expect(await fabricateSpare(part.id, null)).toEqual({ error: "Its spares are already made or on their way." });
    });

    it("tops up: more spares needed, or a spare used, makes only the shortfall", async () => {
      // spare_qty raised from 2 to 3: one more.
      await db.update(schema.parts).set({ spareQty: 3 }).where(eq(schema.parts.id, part.id));
      const more = await fabricateSpare(part.id, null);
      expect(more).toMatchObject({ quantity: 1 });
      expect(await fabricateSpare(part.id, null)).toEqual({ error: "Its spares are already made or on their way." });
      // One spare piece went into the robot (a part broke): one more again.
      const [first] = await db.select().from(schema.parts).where(eq(schema.parts.spareOf, part.id)).orderBy(schema.parts.createdAt).limit(1);
      // Counted in from the spare's part window, as any part's In robot counter.
      await applyPartChanges([first.id], { status: "In Stock" }, { memberId: null, via: "ui" });
      await applyPartChanges([first.id], { add: { inRobot: 1 } }, { memberId: null, via: "ui" });
      const [used] = await db.select().from(schema.parts).where(eq(schema.parts.id, first.id));
      expect(used.inRobot).toBe(1);
      const again = await fabricateSpare(part.id, null);
      expect(again).toMatchObject({ quantity: 1 });
      if (!("spareId" in again)) return;
      const [copy] = await db.select().from(schema.parts).where(eq(schema.parts.id, again.spareId));
      expect(copy).toMatchObject({ spareOf: part.id, quantity: 1, designState: "Released" });
      const copies = await db.select({ quantity: schema.parts.quantity, inRobot: schema.parts.inRobot }).from(schema.parts).where(eq(schema.parts.spareOf, part.id));
      expect(copies.reduce((n, c) => n + c.quantity - c.inRobot, 0)).toBe(3);
      await db.update(schema.parts).set({ spareQty: 2 }).where(eq(schema.parts.id, part.id));
    });

    const undo = async (batchId: string) => {
      const plan = await planUndo(batchId);
      await db.transaction((tx) => applyUndoIn(tx, plan!.reverts, { memberId: null as unknown as string, via: "ui", batchId: randomUUID() }));
      const [row] = await db.select().from(schema.parts).where(eq(schema.parts.id, part.id));
      return row;
    };

    it("sends to assembly and counts into the robot; undo puts the time back", async () => {
      const counted = await applyPartChanges([part.id], { add: { inRobot: 3 } }, { memberId: null, via: "ui" });
      const [after] = await db.select().from(schema.parts).where(eq(schema.parts.id, part.id));
      expect(after.inRobot).toBe(3);
      expect(after.assemblySentAt).toBeInstanceOf(Date);
      expect(await undo(counted.batchId)).toMatchObject({ inRobot: 0, assemblySentAt: null });

      await applyPartChanges([part.id], { sendToAssembly: true }, { memberId: null, via: "ui" });
      const [sent] = await db.select().from(schema.parts).where(eq(schema.parts.id, part.id));
      const off = await applyPartChanges([part.id], { sendToAssembly: false }, { memberId: null, via: "ui" });
      const back = await undo(off.batchId);
      expect(back.assemblySentAt?.toISOString()).toBe(sent.assemblySentAt?.toISOString());
    });
  });
