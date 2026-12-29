// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("Comments' word (database): set TEST_DATABASE_URL", () => {});
else
  describe("Comments' word (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { addComment, addReply, deleteComment, deleteReply, setCommentStatus } = await import("./comments");
    const { finishDesignReview, setCommentReview, startDesignReview } = await import("./designReviews");
    const { commentsWord } = await import("./word");
    const u = randomUUID();
    const [admin] = await db.insert(schema.members).values({ userId: u, email: `${u}@t.org`, name: "Word admin", isAdmin: true }).returning();
    const [robot, other] = await db.insert(schema.robots).values([{ name: "Word bot", year: 2027 }, { name: "Word bot 2", year: 2027 }]).returning();
    afterAll(async () => {
      for (const r of [robot, other]) await db.delete(schema.robots).where(eq(schema.robots.id, r.id));
      await db.delete(schema.members).where(eq(schema.members.id, admin.id));
    });

    it("moves with every change to the robot's comments, replies and reviews, and with nothing else", async () => {
      const seen = [await commentsWord(robot.id)];
      const moved = async () => {
        const w = await commentsWord(robot.id);
        expect(seen).not.toContain(w);
        expect(await commentsWord(robot.id)).toBe(w);
        seen.push(w);
      };
      await startDesignReview(admin, robot.id, { wholeRobot: true, state: "x" });
      await moved();
      const c = await addComment(admin, { robotId: robot.id, systemId: null, body: "Too thin" });
      await moved();
      await setCommentStatus(admin, "edit", c.id, "on_it");
      await moved();
      // Back to open clears who took it: nothing newer to see in its times, only a changed row.
      await setCommentStatus(admin, "edit", c.id, "open");
      await moved();
      const r = await addReply(admin, c.id, "How thick?");
      await moved();
      await deleteReply(admin, r.id);
      expect(seen).toContain(await commentsWord(robot.id)); // as it was before the reply
      await setCommentReview(admin, c.id, null);
      await moved();
      await finishDesignReview(admin, robot.id);
      await moved();
      const w = seen.at(-1);
      await addComment(admin, { robotId: other.id, systemId: null, body: "Another robot" });
      expect(await commentsWord(robot.id)).toBe(w);
      await deleteComment(admin, c.id);
      await moved();
    });
  });
