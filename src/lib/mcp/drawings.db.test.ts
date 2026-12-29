// Runs against a real Postgres when TEST_DATABASE_URL is set. The drawing tools as Claude calls them
// (Harel, 2026-12-23): see the sheet, preview a change with its picture, apply it, stay out of a
// released drawing. The files kept in R2 come from the pocket plate instead.
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { packBody } from "@/lib/drawing/bodyPack";
import { pocketPlate } from "@/lib/drawing/fixtures/pocketPlate";
import { readPart } from "@/lib/drawing/read";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
const plate = pocketPlate();
vi.mock("@/lib/drawing/bodyStore", () => ({ loadBody: async () => packBody(plate.body), saveBody: async () => {} }));
vi.mock("@/lib/drawing/partMesh", async (original) => ({
  ...(await original<object>()),
  keptMeshes: async (_: string, rows: { id: string }[]) => new Map(rows.map((r) => [r.id, plate.mesh])),
}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("drawing tools (database): set TEST_DATABASE_URL", () => {});
else
  describe("drawing tools (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { callTool, WithPicture } = await import("./tools");

    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Drawer", isAdmin: false, team: "cad" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `Drawn bot ${randomUUID().slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "400" }).returning();
    const [part, bearing] = await db
      .insert(schema.parts)
      .values(["1690-27-411-01A Plate", "8x16x5 Radial Bearing"].map((onshapeName) => ({ systemId: system.id, onshapeName, onshapePartId: onshapeName, classification: "inhouse" as const, quantity: 1, process1: "cnc" })))
      .returning();
    await db.insert(schema.partDrawings).values({ partId: part.id, rev: "r1", part: readPart(plate.body)!, edits: {} });

    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });

    const call = async (tool: string, args: Record<string, unknown>) => {
      const r = await callTool(tool, args, { member });
      const [words, png] = r instanceof WithPicture ? [r.result, r.png] : [r, null];
      return { words: words as Record<string, never>, png };
    };
    const isPng = (b: Buffer | null) => !!b && b.subarray(1, 4).toString() === "PNG";

    it("shows the sheet, previews a change with its picture, and saves what was previewed", async () => {
      const seen = await call("get_drawing", { part_id: part.id });
      expect(isPng(seen.png)).toBe(true);
      expect(seen.words).toMatchObject({ kind: "plate", overlaps: [] });
      expect((await call("get_drawing", { part_id: part.id, picture: false })).png).toBeNull();

      const args = {
        part_id: part.id,
        add: [{ holes: ["seat"], fit: { part_id: bearing.id } }],
        add_views: [{ look: "isometric" }, { look: "section", line: "horizontal", through_hole: "bearing" }],
        add_dimensions: [{ view: "front", from: { x: 20, y: 50 }, to: { x: 80, y: 50 }, direction: "horizontal", tolerance_mm: 0.1 }],
        tick: ["tool", "tolerances", "fits"], // its pocket has square corners
        ai_name: "Test AI",
      };
      const preview = await call("edit_drawing", args);
      expect(isPng(preview.png)).toBe(true);
      const edits = async () => (await db.select().from(schema.partDrawings).where(eq(schema.partDrawings.partId, part.id)))[0];
      expect((await edits()).edits).toEqual({});
      await call("edit_drawing", { ...args, confirm_token: preview.words.confirm_token });
      const saved = await edits();
      expect(saved.edits?.extra?.map((x) => x.key)).toEqual(["addiso", "addseca"]);
      expect(saved.edits?.added?.[0]).toMatchObject({ text: "light press fit for\n8x16x5 Radial Bearing\nØ16.1, from the back", fitPartId: bearing.id });
      expect(saved.checksLeft).toBe(0);
      const after = await call("get_drawing", { part_id: part.id });
      expect((after.words.dimensions as { id: string; text: string }[]).at(-1)).toMatchObject({ text: "60 ±0.10" });
    });

    it("says what's wrong in words, and leaves a released drawing alone", async () => {
      await expect(call("edit_drawing", { part_id: part.id, hide: ["nope"], ai_name: "Test AI" })).rejects.toThrow("get_drawing");
      await expect(call("edit_drawing", { part_id: part.id, add: [{ holes: ["seat"], fit: { part_id: randomUUID() } }], ai_name: "Test AI" })).rejects.toThrow("No part");
      const { applyEachPartChanges } = await import("@/lib/parts/apply");
      await applyEachPartChanges([{ id: part.id, changes: { status: "Released" } }], { memberId: member.id, via: "ui" });
      await expect(call("edit_drawing", { part_id: part.id, tick: ["fits"], ai_name: "Test AI" })).rejects.toThrow("locked");
    });
  });
