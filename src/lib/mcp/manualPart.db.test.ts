// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

// MCP add_manual_part is recorded in a batch, so AI logs' Revert takes the part away again
// (audit 2026-12-20 Q2).
if (!url) describe.skip("MCP manual part (database): set TEST_DATABASE_URL", () => {});
else
  describe("MCP manual part (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { and, eq } = await import("drizzle-orm");
    const { callTool } = await import("./tools");
    const { revertAiBatch } = await import("@/lib/review/review");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Adder", isAdmin: true }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Manual bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id));
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("adds the part with a CREATED history row, and Revert moves it to Recently deleted", async () => {
      const args = { system_id: system.id, name: "Spacer 10mm", quantity: 4, ai_name: "Test AI" };
      const preview = (await callTool("add_manual_part", args, { member })) as { confirm_token: string };
      const added = (await callTool("add_manual_part", { ...args, confirm_token: preview.confirm_token }, { member })) as { part_id: string; batch_id: string };
      expect(added.batch_id).toBeTruthy();

      const history = await db.select().from(schema.partHistory).where(eq(schema.partHistory.batchId, added.batch_id));
      expect(history).toMatchObject([{ partId: added.part_id, field: "created", via: "mcp", memberId: member.id }]);
      // The registry logs the run with its batch, which is what AI logs' Revert reads.
      const [log] = await db.select().from(schema.aiLogs).where(and(eq(schema.aiLogs.memberId, member.id), eq(schema.aiLogs.tool, "add_manual_part")));
      expect(log.batchId).toBe(added.batch_id);

      await revertAiBatch(added.batch_id, member.id, "ui");
      expect(await db.select().from(schema.parts).where(eq(schema.parts.id, added.part_id))).toEqual([]);
      const trash = await db.select().from(schema.deletedRecords).where(eq(schema.deletedRecords.deletedBy, member.id));
      expect(trash.map((t) => t.kind)).toEqual(["part"]);
    });
  });
