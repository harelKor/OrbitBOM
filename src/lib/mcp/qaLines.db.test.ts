// Runs against a real Postgres when TEST_DATABASE_URL is set. Claude's QA lines as it writes them:
// read a system, preview, apply (plan/qa-beside-drawing.md).
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import { pocketPlate } from "@/lib/drawing/fixtures/pocketPlate";
import { readPart } from "@/lib/drawing/read";

vi.mock("server-only", () => ({}));
const url = process.env.TEST_DATABASE_URL;

if (!url) describe.skip("QA line tools (database): set TEST_DATABASE_URL", () => {});
else
  describe("QA line tools (database)", async () => {
    process.env.DATABASE_URL = url;
    process.env.MCP_SECRET = "test-secret";
    const { db, schema } = await import("@/db");
    const { eq } = await import("drizzle-orm");
    const { callTool } = await import("./tools");
    const { loadPartQa } = await import("@/lib/qa/qa");
    const userId = randomUUID();
    const [member] = await db.insert(schema.members).values({ userId, email: `${userId}@t.org`, name: "Checker", isAdmin: false, team: "cad" }).returning();
    const [robot] = await db.insert(schema.robots).values({ name: `QA lines ${userId.slice(0, 6)}`, year: 2027 }).returning();
    const [system] = await db.insert(schema.systems).values({ robotId: robot.id, name: "400" }).returning();
    // A QA waits in the middle of it: Claude still sees the last one, with the drawing's lines.
    const [part] = await db
      .insert(schema.parts)
      .values({ systemId: system.id, onshapeName: "Plate", classification: "inhouse", quantity: 1, process1: "cnc", doneProcess1: 1, addedProcesses: [{ machine: "bending", done: 0, qa: true, qaDone: false }] })
      .returning();
    await db.insert(schema.partDrawings).values({ partId: part.id, rev: "r1", part: readPart(pocketPlate().body)!, edits: {} });
    afterAll(async () => {
      await db.delete(schema.robots).where(eq(schema.robots.id, robot.id));
      await db.delete(schema.aiLogs).where(eq(schema.aiLogs.memberId, member.id));
      await db.delete(schema.members).where(eq(schema.members.id, member.id));
    });
    const call = async (tool: string, args: object) => (await callTool(tool, args as Record<string, unknown>, { member })) as Record<string, never>;

    it("reads a system's parts, previews lines and writes them", async () => {
      const { parts } = (await call("get_qa_checklists", { system_id: system.id })) as unknown as { parts: { part_id: string; lines: { key: string }[]; drawing: { notes: { id: string }[]; dimensions: { id: string }[] } }[] };
      expect(parts.map((p) => p.part_id)).toEqual([part.id]);
      expect(parts[0].lines.map((l) => l.key)).toEqual(expect.arrayContaining([expect.stringMatching(/^[td]:/)]));
      const why = "The screw holds the gearbox";
      const write = (place: string[]) => ({ ai_name: "Claude Test", parts: [{ part_id: part.id, add: [{ text: "The screw goes all the way in", why, place }], take_off: [{ key: parts[0].lines[0].key, why: "Not on this part" }] }] });
      await expect(call("set_qa_lines", write(["dim:overall-x"]))).rejects.toThrow("cut straight from the CAD");
      const args = write([parts[0].drawing.notes[0].id]);
      const seen = await call("set_qa_lines", args);
      expect(seen.preview).toMatchObject([{ add: ["The screw goes all the way in"], take_off: [expect.any(String)] }]);
      expect((await loadPartQa(part.id))!.own).toEqual([]);
      await call("set_qa_lines", { ...args, confirm_token: seen.confirm_token });
      expect((await loadPartQa(part.id))!.own).toMatchObject([{ text: "The screw goes all the way in", ai: { name: "Claude Test", why } }]);
    });
  });
