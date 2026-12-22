// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

// Names sent with a setup (plan/claude-setup.md, Harel 2026-12-22): they wait in To Review with the
// rest, Reject puts the old name back, and two parts of a system can't get one code.
if (!url) describe.skip("set_up_parts names (database): set TEST_DATABASE_URL", () => {});
else
  describe("set_up_parts names (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { callTool } = await import("./tools");
    const { approveReviews, rejectReviews } = await import("@/lib/review/review");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Namer", isAdmin: false, team: "cad" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: "Named bot", year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "300" }).returning();
    const [a, b, taken] = await db
      .insert(schema.parts)
      .values(["Part 1", "Part 2", "1690-27-312-01A"].map((onshapeName) => ({ systemId: system.id, onshapeName, quantity: 1 })))
      .returning();
    const nameNow = async (id: string) => (await db.select({ n: schema.parts.displayName }).from(schema.parts).where(eq(schema.parts.id, id)))[0].n;
    const setup = (list: { part_id: string; name: string }[]) => ({ parts: list.map((p) => ({ ...p, reason: "Holds the roller" })), ai_name: "Test AI" });

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    it("names parts at once, to approve or reject in To Review", async () => {
      const args = setup([{ part_id: a.id, name: "1690-27-311-01A Roller plate" }, { part_id: b.id, name: "1690-27-311-02A" }]);
      const preview = (await callTool("set_up_parts", args, { member })) as { count: number; confirm_token: string };
      expect(preview.count).toBe(2);
      expect(await nameNow(a.id)).toBeNull();
      await callTool("set_up_parts", { ...args, confirm_token: preview.confirm_token }, { member });
      expect(await nameNow(a.id)).toBe("1690-27-311-01A Roller plate");
      const waiting = await db.select().from(schema.partReviews).where(inArray(schema.partReviews.partId, [a.id, b.id]));
      expect(waiting.map((w) => w.changes.displayName?.from)).toEqual([null, null]);

      await approveReviews([a.id], member.id);
      await rejectReviews([b.id], member.id);
      expect(await nameNow(a.id)).toBe("1690-27-311-01A Roller plate");
      expect(await nameNow(b.id)).toBeNull();
    });

    it("says so when the system's robot has no 3D model yet", async () => {
      await expect(callTool("get_system_model", { system_id: system.id }, { member })).rejects.toThrow("no 3D model yet");
    });

    it("refuses a code another part has, whatever its letter, and one given twice", async () => {
      await expect(callTool("set_up_parts", setup([{ part_id: b.id, name: "1690-27-312-01B" }]), { member })).rejects.toThrow("one code");
      await expect(callTool("set_up_parts", setup([{ part_id: b.id, name: "1690-27-313-01A" }, { part_id: taken.id, name: "1690-27-313-01A x" }]), { member })).rejects.toThrow("one code");
      // Its own code with a new letter is fine.
      expect(await callTool("set_up_parts", setup([{ part_id: taken.id, name: "1690-27-312-01B" }]), { member })).toMatchObject({ count: 1 });
    });
  });
