// Runs against a real Postgres when TEST_DATABASE_URL is set.
// What a batch still has to make once QA sends some of it back, and when its G-code is older than its parts.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/visits", () => ({ currentVisit: async () => null }));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("a batch's pieces (database): set TEST_DATABASE_URL", () => {});
else
  describe("a batch's pieces (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { amountsToMake, submitQa } = await import("@/lib/qa/qa");
    const { listRobotGroups } = await import("@/lib/data/groups");
    const { forgetGcodeParts, keepGcodeParts } = await import("./staleDb");

    const tag = randomUUID().slice(0, 6);
    const [member] = await db.insert(schema.members).values({ userId: randomUUID(), email: `batch-${tag}@t.org`, name: "Checker" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Batch bot ${tag}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Arm" }).returning();
    const cut = { systemId: system.id, classification: "inhouse" as const, process1: "laser", material: "3mm", quantity: 10, doneProcess1: 10 };
    const [a, b, c] = await db.insert(schema.parts).values([{ ...cut, onshapeName: "A" }, { ...cut, onshapeName: "B" }, { ...cut, onshapeName: "C" }]).returning();
    const [d] = await db.insert(schema.parts).values({ ...cut, onshapeName: "D", doneProcess1: 0, designState: "Released" }).returning();
    const [batch] = await db.insert(schema.partGroups).values({ robotId: robot.id, name: "Laser 30/12", machine: "laser" }).returning();
    await db.insert(schema.groupMembers).values([a, b, c].map((p) => ({ groupId: batch.id, partId: p.id, keySnapshot: {} })));

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const members = async () => db.select({ part: schema.parts }).from(schema.groupMembers).innerJoin(schema.parts, eq(schema.parts.id, schema.groupMembers.partId)).where(eq(schema.groupMembers.groupId, batch.id));
    const amounts = async () => {
      const got = await amountsToMake("laser", (await members()).map((r) => r.part));
      return Object.fromEntries([a, b, c, d].filter((p) => got.has(p.id)).map((p) => [p.onshapeName, got.get(p.id)]));
    };
    const olderThan = async () => (await listRobotGroups(robot.id)).find((g) => g.id === batch.id)?.gcode?.olderThan;

    it("keeps every part while nothing is sent back", async () => {
      expect(await amounts()).toEqual({ A: 10, B: 10, C: 10 });
      await db.transaction(async (tx) => {
        await tx.insert(schema.groupFiles).values({ groupId: batch.id, r2Key: `groups/${batch.id}/gcode/1.nc`, filename: "1.nc", type: "gcode" });
        await keepGcodeParts(tx, batch.id, `groups/${batch.id}/gcode/1.nc`);
      });
      expect(await olderThan()).toEqual([]);
    });

    it("calls the G-code older than a part that joined the batch after it", async () => {
      await db.insert(schema.groupMembers).values({ groupId: batch.id, partId: d.id, keySnapshot: {} });
      expect(await olderThan()).toEqual(["D"]);
    });

    it("after a partial QA fail, lists only the failed pieces and the parts still to cut, and the G-code is older than them", async () => {
      expect(await submitQa(a.id, {}, "Reproduction", "Cracked", member.id, 3)).toHaveProperty("batchId");
      expect(await amounts()).toEqual({ A: 3, B: 0, C: 0, D: 10 });
      expect((await olderThan())?.sort()).toEqual(["A", "D"]);
    });

    it("a new G-code is made for the batch as it is now; removing it forgets its parts", async () => {
      const key = `groups/${batch.id}/gcode/2.nc`;
      await db.transaction(async (tx) => {
        await tx.delete(schema.groupFiles).where(eq(schema.groupFiles.groupId, batch.id));
        await tx.insert(schema.groupFiles).values({ groupId: batch.id, r2Key: key, filename: "2.nc", type: "gcode" });
        await keepGcodeParts(tx, batch.id, key);
      });
      expect(await olderThan()).toEqual([]);
      await db.delete(schema.groupFiles).where(eq(schema.groupFiles.groupId, batch.id));
      await forgetGcodeParts(batch.id);
      const [row] = await db.select({ layoutData: schema.partGroups.layoutData }).from(schema.partGroups).where(eq(schema.partGroups.id, batch.id));
      expect(row.layoutData).toBeNull();
    });
  });
