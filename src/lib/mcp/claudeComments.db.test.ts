// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/reviews/partPoint", () => ({ partPoints: async (_: string, keys: string[]) => new Map(keys.map((k) => [k, [1, 2, 3]])) }));
const url = process.env.TEST_DATABASE_URL;

// Claude comments on the CAD page like a member does (Harel, 2026-12-29).
if (!url) describe.skip("Claude's comments (database): set TEST_DATABASE_URL", () => {});
else
  describe("Claude's comments (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq, inArray } = await import("drizzle-orm");
    const { callTool } = await import("./tools");
    const { listComments } = await import("@/lib/data/cadReview");

    const make = async (name: string, isAdmin = false) => {
      const userId = randomUUID();
      return (await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name, isAdmin }).returning())[0];
    };
    const [noa, dan] = [await make("Noa"), await make("Dan")];
    const [robot, other] = await db.insert(schema.robots).values([{ name: "Talk bot", year: 2027 }, { name: "Other bot", year: 2027 }]).returning();
    const [arm, far] = await db.insert(schema.systems).values([{ robotId: robot.id, name: "Arm" }, { robotId: other.id, name: "Far" }]).returning();
    const [plate, foreign] = await db
      .insert(schema.parts)
      .values([{ systemId: arm.id, sourceDid: "d", sourceEid: "e", onshapePartId: "P", onshapeName: "Plate" }, { systemId: far.id, sourceDid: "d", sourceEid: "e", onshapePartId: "F", onshapeName: "Foreign" }])
      .returning();
    afterAll(async () => {
      await db.delete(schema.aiLogs).where(inArray(schema.aiLogs.memberId, [noa.id, dan.id]));
      await db.delete(schema.robots).where(inArray(schema.robots.id, [robot.id, other.id]));
      await db.delete(schema.members).where(inArray(schema.members.id, [noa.id, dan.id]));
    });
    const run = async <T = { id: string; ids: string[] }>(tool: string, input: object, member = noa) => {
      const args = { ai_name: "Claude Opus 5.5", ...input };
      const { confirm_token } = (await callTool(tool, args, { member } as never)) as { confirm_token: string };
      return (await callTool(tool, { ...args, confirm_token }, { member } as never)) as T;
    };
    const mine = async () => (await listComments({ robotId: robot.id })).map((c) => ({ by: c.author, asked: c.ai?.askedBy, avatar: c.authorAvatar, on: c.systemName, text: c.body, pin: c.pin, part: c.partName }));

    it("writes a review as Claude: the whole robot, a system and a part, with its place in 3D", async () => {
      await run("add_review_comments", { robot_id: robot.id, comments: [{ text: "Two **big** things" }, { system_id: arm.id, text: "Arm is heavy" }, { system_id: arm.id, part_id: plate.id, text: "Thin" }] });
      const claude = { by: "Claude", asked: "Noa", avatar: "/claude.svg" };
      expect(await mine()).toEqual([
        { ...claude, on: null, text: "Two **big** things", pin: null, part: null },
        { ...claude, on: "Arm", text: "Arm is heavy", pin: null, part: null },
        { ...claude, on: "Arm", text: "Thin", pin: [1, 2, 3], part: "Plate" },
      ]);
      const read = (await callTool("list_review_comments", { robot_id: robot.id }, { member: dan } as never)) as { comments: object[] };
      expect(read.comments).toHaveLength(3);
      expect(read.comments[1]).toMatchObject({ system: "Arm", by: "Claude", written_by_ai: true, asked_by: "Noa" });
    });

    it("joins the Design Review that is open", async () => {
      await db.insert(schema.designReviews).values({ robotId: robot.id, seq: 1, wholeRobot: true, state: "Now", startedBy: noa.id });
      const { ids } = await run("add_review_comment", { system_id: arm.id, text: "In the DR" });
      expect((await listComments(arm.id)).find((c) => c.id === ids[0])?.designReview?.name).toBe("DR 1");
    });

    it("refuses a system or part of another robot, and an over-long member's comment", async () => {
      const at = (input: object) => callTool("add_review_comments", { ai_name: "Claude", robot_id: robot.id, ...input }, { member: noa } as never);
      await expect(at({ comments: [{ system_id: far.id, text: "x" }] })).rejects.toThrow("isn't on that robot");
      await expect(at({ comments: [{ system_id: arm.id, part_id: foreign.id, text: "x" }] })).rejects.toThrow("isn't in this system");
      await expect(callTool("add_review_comment", { ai_name: "Claude", system_id: arm.id, as_member: true, text: "x".repeat(2001) }, { member: noa } as never)).rejects.toThrow("2000");
      await expect(callTool("add_review_comment", { ai_name: "Claude", text: "Nowhere" }, { member: noa } as never)).rejects.toThrow("robot_id");
    });

    it("posts a member's own words as theirs, and only changes what an AI wrote for them", async () => {
      const own = (await run("add_review_comment", { system_id: arm.id, text: "My words", as_member: true })).ids[0];
      expect((await listComments(arm.id)).find((c) => c.id === own)).toMatchObject({ author: "Noa", ai: null });
      const edit = (input: object, member = noa) => run("edit_review_comment", input, member);
      await expect(edit({ comment_id: own, text: "Changed" })).rejects.toThrow("an AI wrote");

      const { ids } = await run("add_review_comment", { system_id: arm.id, text: "First" });
      const reply = (await run("reply_to_review_comment", { comment_id: ids[0], text: "And this" })).id;
      await expect(edit({ comment_id: ids[0], text: "No" }, dan)).rejects.toThrow("own sessions");
      await edit({ comment_id: ids[0], text: "Second" });
      let c = (await listComments(arm.id)).find((x) => x.id === ids[0])!;
      expect(c).toMatchObject({ body: "Second", replies: [{ author: "Claude", ai: { askedBy: "Noa" } }] });
      expect(c.editedAt).toBeTruthy();
      await edit({ reply_id: reply, delete: true });
      c = (await listComments(arm.id)).find((x) => x.id === ids[0])!;
      expect(c.replies).toEqual([]);
      await edit({ comment_id: ids[0], delete: true });
      expect((await listComments(arm.id)).some((x) => x.id === ids[0])).toBe(false);
    });
  });
