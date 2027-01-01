// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { BomRow } from "@/lib/onshape/bom";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Steps follow their parts (database): set TEST_DATABASE_URL", () => {});
else
  describe("Steps follow their parts (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyBomRows, sigKey } = await import("./applyBom");
    const { emptyGuide, newShot } = await import("@/lib/assembly/guide");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Rekey" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Rekey bot", year: 2027 }).returning();
    const [sys, other] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Arm" }, { robotId: robot.id, name: "Base" }]).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const row = (onshapePartId: string, onshapeName: string): BomRow => ({ sourceDid: "d", sourceWid: "w", sourceWvm: null, sourceEid: "e", onshapePartId, onshapeName, partNumber: null, description: null, material: null, onshapeMaterial: null, quantity: 1, process1: null, process2: null }) as unknown as BomRow;
    const sync = (systemId: string, rows: BomRow[]) => db.transaction((tx) => applyBomRows(tx, systemId, rows, { memberId: member.id, batchId: randomUUID(), sigs: Object.fromEntries(rows.map((r) => [sigKey(r), `shape of ${r.onshapeName.split(" ")[0]}`])) }));
    // Shapes tell which part is which, as in a real update.
    const bolt = [row("B", "Bolt M4x10"), row("B", "Bolt M4x20")]; // one part key for every length
    await sync(sys.id, [row("J1", "Plate"), row("J2", "Tube"), ...bolt]);
    await sync(other.id, [row("J2", "Tube")]);

    const mine = { ...emptyGuide(), shots: [{ ...newShot(null), clear: ["d:e:J1"], hidden: ["d:e:J2#x"], moves: [{ items: ["d:e:J1"], path: [], start: 0, end: 1, at: [] }], labels: [{ item: "d:e:J1#a", at: [0, 0, 0], d: [0, 0], text: { en: "in", he: "" } }] }] } as unknown as ReturnType<typeof emptyGuide>;
    const [step] = await db.insert(schema.assemblySteps).values({ systemId: sys.id, kind: "step", title: "Arm", position: 0, partKeys: ["d:e:J1#a", "d:e:J2", "d:e:B"], guide: mine }).returning();
    const [whole] = await db.insert(schema.assemblySteps).values({ robotId: robot.id, kind: "step", title: "Whole", position: 0, partKeys: ["d:e:J1", "d:e:J2"] }).returning();
    await db.insert(schema.assemblySubs).values([{ systemId: sys.id, code: "n1", name: "One" }, { systemId: sys.id, code: "n2", name: "Two" }]);
    await db.insert(schema.assemblySubParts).values([{ systemId: sys.id, partKey: "d:e:J1", code: "n1" }, { systemId: sys.id, partKey: "d:e:J2", code: "n2" }]);
    const read = async (id: string) => (await db.select().from(schema.assemblySteps).where(eq(schema.assemblySteps.id, id)))[0];
    const held = async () => Object.fromEntries((await db.select().from(schema.assemblySubParts).where(eq(schema.assemblySubParts.systemId, sys.id))).map((r) => [r.partKey, r.code]));

    const edge = { key: "d:e:J1", kind: "edge", n: 3, sig: { m: [1, 2, 3], l: 5 } } as unknown as NonNullable<typeof schema.reviewComments.$inferSelect.anchor>;
    const [onPlate, onRobot] = await db
      .insert(schema.reviewComments)
      .values([
        { robotId: robot.id, systemId: sys.id, body: "This edge", partKey: "d:e:J1", anchor: edge, anchors: [edge, { ...edge, key: "d:e:J2" }] },
        { robotId: robot.id, body: "Whole robot", partKey: "d:e:J2" },
      ])
      .returning();
    await db.insert(schema.reviewCommentReplies).values({ commentId: onPlate.id, body: "And here", partKey: "d:e:J2" });
    const comment = async (id: string) => (await db.select().from(schema.reviewComments).where(eq(schema.reviewComments.id, id)))[0];

    it("two parts that swapped ids", async () => {
      await sync(sys.id, [row("J2", "Plate"), row("J1", "Tube"), ...bolt]);
      const now = (await db.select().from(schema.parts).where(eq(schema.parts.systemId, sys.id))).map((p) => `${p.onshapeName} ${p.onshapePartId}`);
      expect(now).toEqual(expect.arrayContaining(["Plate J2", "Tube J1"]));
      const s = await read(step.id);
      expect(s.partKeys).toEqual(["d:e:J2#a", "d:e:J1", "d:e:B"]);
      expect(s.guide!.shots[0]).toMatchObject({ clear: ["d:e:J2"], hidden: ["d:e:J1#x"], moves: [{ items: ["d:e:J2"] }], labels: [{ item: "d:e:J2#a" }] });
      expect(s.updatedAt.getTime()).toBeGreaterThan(step.updatedAt.getTime());
      expect(await held()).toEqual({ "d:e:J2": "n1", "d:e:J1": "n2" });
      // The comment, its edges and the reply follow; one on the whole robot doesn't, as J2 is still the other system's.
      expect(await comment(onPlate.id)).toMatchObject({ partKey: "d:e:J2", anchor: { key: "d:e:J2", n: 3 }, anchors: [{ key: "d:e:J2" }, { key: "d:e:J1" }] });
      expect((await db.select().from(schema.reviewCommentReplies).where(eq(schema.reviewCommentReplies.commentId, onPlate.id)))[0].partKey).toBe("d:e:J1");
      expect((await comment(onRobot.id)).partKey).toBe("d:e:J2");
    });

    it("the robot's own column, but for a key another system still has", async () => {
      expect((await read(whole.id)).partKeys).toEqual(["d:e:J2"]); // J2 is still the other system's tube
      await sync(sys.id, [row("J9", "Plate"), row("J8", "Tube"), ...bolt]);
      expect((await read(whole.id)).partKeys).toEqual(["d:e:J2"]);
      expect((await read(step.id)).partKeys).toEqual(["d:e:J9#a", "d:e:J8", "d:e:B"]);
    });

    it("one length of a screw with another id leaves the step's screws as they are", async () => {
      await sync(sys.id, [row("J9", "Plate"), row("J8", "Tube"), row("C", "Bolt M4x10"), row("B", "Bolt M4x20")]);
      expect((await read(step.id)).partKeys).toEqual(["d:e:J9#a", "d:e:J8", "d:e:B"]);
    });
  });
