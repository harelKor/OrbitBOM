// Runs against a real Postgres when TEST_DATABASE_URL is set.
// A drawing follows its part's picture when only the picture's name is new, so it isn't called
// outdated: a first sync makes the drawings before the first pictures.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("drawing and picture names (database): set TEST_DATABASE_URL", () => {});
else
  describe("drawing and picture names (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { drawingFollowsPicture } = await import("./rev");
    const [robot] = await db.insert(schema.robots).values({ name: `Rev bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();
    afterAll(() => db.delete(schema.robots).where(eq(schema.robots.id, robot.id)).then(() => {}));

    const view = (rev: string | null) => ({ key: "x1", dir: [0, 0, 1], right: [1, 0, 0], out: { w: 1, h: 1, lines: [], holes: [], rev } });
    async function drawn(rev: string | null, versions: number) {
      const [p] = await db.insert(schema.parts).values({ systemId: system.id, onshapeName: "plate", classification: "inhouse", quantity: 1 }).returning();
      await db.insert(schema.partDrawings).values({ partId: p.id, rev, part: {} as never, edits: { extra: [view(rev)] } as never });
      for (let i = 0; i < versions; i++) {
        const [v] = await db.insert(schema.systemVersions).values({ systemId: system.id, state: "committed", seq: Math.floor(Math.random() * 1e9), changes: [], detectedAt: new Date() }).returning();
        await db.insert(schema.partVersions).values({ versionId: v.id, partId: p.id, change: "added", snapshot: {} as never });
      }
      return p.id;
    }
    async function after(id: string, old: string | null, rev: string) {
      await db.transaction((tx) => drawingFollowsPicture(tx, id, old, rev));
      const [d] = await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, id));
      return [d.rev, d.edits.extra?.[0].out?.rev];
    }

    it("takes the name of the part's first picture, with its views", async () => {
      expect(await after(await drawn(null, 1), null, "h1")).toEqual(["h1", "h1"]);
    });
    it("stays unnamed when the part has had another version since", async () => {
      expect(await after(await drawn(null, 2), null, "h1")).toEqual([null, null]);
    });
    it("follows a new name of the same picture, and leaves an older drawing outdated", async () => {
      expect(await after(await drawn("g1", 1), "g1", "h1")).toEqual(["h1", "h1"]);
      expect(await after(await drawn("g0", 1), "g1", "h1")).toEqual(["g0", "g0"]);
    });
    it("follows it with an older view on it too, still out of date by that view", async () => {
      const id = await drawn("g1~", 1);
      expect(await after(id, "g1", "h1")).toEqual(["h1~", "g1~"]);
    });
  });
