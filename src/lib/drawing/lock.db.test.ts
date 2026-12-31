// Runs against a real Postgres when TEST_DATABASE_URL is set.
// Drawings locked at release (plan/drawing-lock.md, DRW-1): a released part's drawing can't be
// saved until it's unlocked; once unlocked the shop keeps the drawing as released and sees the
// change flagged; Lock again or a new release makes the edited one the shop's.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterAll, describe, expect, it, vi } from "vitest";
import { readBodies } from "./brep";
import { readPart } from "./read";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("drawing lock (database): set TEST_DATABASE_URL", () => {});
else
  describe("drawing lock (database)", async () => {
    process.env.DATABASE_URL = url;
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { applyEachPartChanges } = await import("@/lib/parts/apply");
    const { madeOf, saveDrawingEdits, unlockDrawing, relockDrawing, seeDrawingChange, drawingWriteDenied } = await import("./lockDb");
    const { loadDrawing } = await import("./make");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Lock Tester" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Lock bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "Intake" }).returning();

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const ctx = { memberId: member.id, via: "ui" as const };
    const SAVED = { savedAt: expect.any(String) };
    // Harel's test plate: Save lays the drawing out to count its checklist's open lines.
    const fixture = (kind: string) => JSON.parse(gunzipSync(readFileSync(new URL(`./fixtures/plate.${kind}.json.gz`, import.meta.url))).toString());
    const geometry = readPart(readBodies(fixture("bodydetails"), fixture("tessellatededges"))[0])!;
    const who = { id: member.id, name: member.name };
    const drawingOf = async (id: string) => (await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, id)))[0];

    async function partWithDrawing(name: string) {
      const [p] = await db
        .insert(schema.parts)
        .values({ systemId: system.id, onshapePartId: name, onshapeName: name, classification: "inhouse", quantity: 2, process1: "laser" })
        .returning();
      await db.insert(schema.partDrawings).values({ partId: p.id, rev: "r1", part: geometry, edits: { text: { n1: "as released" } } });
      return p.id;
    }

    it("edits freely before release, refuses once released", async () => {
      const id = await partWithDrawing("plate-a");
      expect(await saveDrawingEdits(id, { text: { n1: "draft" } }, member.id)).toEqual(SAVED);
      await applyEachPartChanges([{ id, changes: { status: "Released" } }], ctx);
      expect(await saveDrawingEdits(id, { text: { n1: "late" } }, member.id)).toMatchObject({ status: 409 });
      expect(await drawingWriteDenied(id)).toMatch(/locked/);
      expect((await drawingOf(id)).edits).toEqual({ text: { n1: "draft" } });
      expect((await drawingOf(id)).checksLeft).toBe(2); // tolerances and fits, for a member to tick
      expect((await loadDrawing(id))?.lock).toEqual({ state: "locked", changed: false });
    });

    it("refuses a save made on the drawing as it was before it was made again", async () => {
      const id = await partWithDrawing("plate-f");
      const opened = madeOf((await drawingOf(id)).part);
      expect(await saveDrawingEdits(id, { text: { n1: "one" } }, member.id, opened)).toEqual(SAVED);
      // Read again as it is: the same drawing.
      await db.update(schema.partDrawings).set({ part: { ...geometry, reader: 99 } }).where(eq(schema.partDrawings.partId, id));
      expect(await saveDrawingEdits(id, { text: { n1: "two" } }, member.id, opened)).toEqual(SAVED);
      if (geometry.kind !== "plate") throw new Error(geometry.kind);
      await db.update(schema.partDrawings).set({ part: { ...geometry, thickness: 3 } }).where(eq(schema.partDrawings.partId, id));
      expect(await saveDrawingEdits(id, { text: { n1: "late" } }, member.id, opened)).toMatchObject({ status: 409, error: expect.stringMatching(/made again/) });
      expect((await drawingOf(id)).edits).toEqual({ text: { n1: "two" } });
      expect(await saveDrawingEdits(id, { text: { n1: "ai" } }, member.id)).toEqual(SAVED); // an MCP edit reads it first
    });

    it("refuses the second of two saves made on the drawing as loaded, and takes the next one from the first's answer", async () => {
      const id = await partWithDrawing("plate-g");
      const loaded = (await loadDrawing(id, { live: true }))!.savedAt;
      const first = await saveDrawingEdits(id, { text: { n1: "mine" } }, member.id, null, loaded);
      expect(first).toEqual(SAVED);
      expect(await saveDrawingEdits(id, { text: { n1: "theirs" } }, member.id, null, loaded)).toEqual({ error: "This drawing changed meanwhile. Reload to see it.", status: 409 });
      expect((await drawingOf(id)).edits).toEqual({ text: { n1: "mine" } });
      expect(await saveDrawingEdits(id, { text: { n1: "mine again" } }, member.id, null, first.savedAt)).toEqual(SAVED);
      expect((await loadDrawing(id, { live: true }))!.savedAt).toBe((await drawingOf(id)).updatedAt.toISOString());
    });

    it("unlocked: the shop keeps the released drawing and sees the change until Got it", async () => {
      const id = await partWithDrawing("plate-b");
      await applyEachPartChanges([{ id, changes: { status: "Released" } }], ctx);
      expect(await unlockDrawing(id, who, "  ")).toMatchObject({ error: expect.any(String) });
      expect(await unlockDrawing(id, who, "hole moved")).toEqual({});
      expect(await saveDrawingEdits(id, { text: { n1: "fixed" } }, member.id)).toEqual(SAVED);

      const shop = await loadDrawing(id);
      expect(shop?.drawing.edits).toEqual({ text: { n1: "as released" } });
      expect(shop?.kept).toBe(true);
      expect(shop?.lock).toMatchObject({ state: "open", reason: "hole moved", by: "Lock Tester", changed: true });
      expect((await loadDrawing(id, { live: true }))?.drawing.edits).toEqual({ text: { n1: "fixed" } });

      expect(await seeDrawingChange(id, member.id)).toEqual({});
      expect((await loadDrawing(id))?.lock.changed).toBe(false);
    });

    it("lock again sends the edited drawing to the shop, still flagged", async () => {
      const id = await partWithDrawing("plate-c");
      await applyEachPartChanges([{ id, changes: { status: "Released" } }], ctx);
      await unlockDrawing(id, who, "tolerance");
      await saveDrawingEdits(id, { text: { n1: "±0.05" } }, member.id);
      expect(await relockDrawing(id)).toEqual({});
      const shop = await loadDrawing(id);
      expect(shop?.drawing.edits).toEqual({ text: { n1: "±0.05" } });
      expect(shop?.lock).toMatchObject({ state: "locked", changed: true, reason: "tolerance", by: "Lock Tester" });
      expect((await drawingOf(id)).released).toBeNull();
    });

    it("a new release locks the drawing as it is and clears the flag", async () => {
      const id = await partWithDrawing("plate-d");
      await applyEachPartChanges([{ id, changes: { status: "Released" } }], ctx);
      await unlockDrawing(id, who, "thicker");
      await saveDrawingEdits(id, { text: { n1: "6 mm" } }, member.id);
      await applyEachPartChanges([{ id, changes: { status: "Reproduction" } }], ctx);
      const row = await drawingOf(id);
      expect(row.released).toBeNull();
      expect(row.lock).toBeNull();
      expect((await loadDrawing(id))?.drawing.edits).toEqual({ text: { n1: "6 mm" } });
    });

    it("back at Not Started, the drawing edits freely again", async () => {
      const id = await partWithDrawing("plate-e");
      await applyEachPartChanges([{ id, changes: { status: "Released" } }], ctx);
      await applyEachPartChanges([{ id, changes: { status: "Not Started" } }], ctx);
      expect(await saveDrawingEdits(id, { text: { n1: "redo" } }, member.id)).toEqual(SAVED);
    });
  });
