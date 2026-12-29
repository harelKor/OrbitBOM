// Runs against a real Postgres when TEST_DATABASE_URL is set.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { newSnipPath } from "./snipPath";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("CAD comments (database): set TEST_DATABASE_URL", () => {});
else
  describe("CAD comments (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { addComment, addReply, deleteComment } = await import("./comments");

    const mk = async (name: string) => {
      const u = randomUUID();
      const [m] = await db.insert(schema.members).values({ userId: u, email: `${u}@t.org`, name }).returning();
      return m;
    };
    const [one, two] = [await mk("One"), await mk("Two")];
    const [robot] = await db.insert(schema.robots).values({ name: "Comments bot", year: 2027 }).returning();
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      for (const m of [one, two]) await db.delete(schema.members).where(eq(schema.members.id, m.id));
    });
    const write = (extra: object) => addComment(one, { robotId: robot.id, systemId: null, body: "Too close", ...extra });

    it("keeps a part of the older version in a compare by its own key, with its edges", async () => {
      const edge = { key: "~d:e:p", kind: "edge", n: 3, sig: { k: "line", c: [1, 2, 3], d: [1, 0, 0], s: 100 }, at: [10, 20, 30] };
      const c = await write({ partKey: "~d:e:p", partName: "Plate", anchor: edge, anchors: [edge, { ...edge, key: "d:e:q", n: 4 }] });
      expect(c).toMatchObject({ partKey: "d:e:p", partName: "Plate", anchor: { ...edge, key: "d:e:p" } });
      expect(c.anchors?.map((a) => a.key)).toEqual(["d:e:p", "d:e:q"]);
      expect((await addReply(two, c.id, "This one", { partKey: "~d:e:q", partName: "Rail" })).partKey).toBe("d:e:q");
    });

    it("takes a snip of the writer's own, once", async () => {
      const snip = (path: string) => ({ path, w: 100, h: 80, strokes: [] });
      const mine = newSnipPath(one.id, randomUUID(), "jpg");
      const c = await write({ snip: snip(mine) });
      expect(c.snip?.path).toBe(mine);
      await expect(write({ snip: snip(mine) })).rejects.toThrow(/snip/);
      await expect(write({ snip: snip(newSnipPath(two.id, randomUUID(), "jpg")) })).rejects.toThrow(/snip/);
      await expect(addReply(two, c.id, "Look", { snip: snip(mine) })).rejects.toThrow(/snip/);
    });

    it("still knows a picture from before paths had a member in them", async () => {
      const path = `review-snips/${randomUUID()}.png`;
      const c = await write({ snip: { path, w: 100, h: 80, strokes: [] } });
      expect(c.snip?.path).toBe(path);
      await expect(addReply(two, c.id, "Look", { snip: { path, w: 100, h: 80, strokes: [] } })).rejects.toThrow(/snip/);
      expect((await deleteComment(one, c.id)).id).toBe(c.id);
    });
  });
