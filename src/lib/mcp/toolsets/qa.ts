import "server-only";
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { MAX_ADDED, planClaudeLines, qaForClaude, saveClaudeLines, type ClaudeLines } from "@/lib/qa/claude";
import { nameOf, parts, read, ToolError, uuid, write } from "../registry";

// Claude's lines on parts' QA checklists (plan/qa-beside-drawing.md, Harel 2026-12-27).
// How to choose them: .claude/skills/qa-checklists/SKILL.md.

const AT_ONCE = 40;

read(
  "get_qa_checklists",
  "member",
  `What is checked at a part's QA before it's approved, for some parts or a system's made parts (${AT_ONCE} at a time; next says where to go on): its lines with their keys and where each is from, lines taken off, its drawing's dimensions, notes and holes with their ids, how it's made, and why it failed QA before.`,
  z.object({ part_ids: z.array(uuid).min(1).max(AT_ONCE).optional(), system_id: uuid.optional(), skip: z.number().int().min(0).optional() }),
  async ({ part_ids, system_id, skip = 0 }) => {
    if (!part_ids === !system_id) throw new ToolError("Give part_ids or system_id.");
    const rows = await db
      .select()
      .from(parts)
      .where(part_ids ? inArray(parts.id, part_ids) : and(eq(parts.systemId, system_id!), ne(parts.classification, "cots"), isNull(parts.removedFromCadAt), isNull(parts.spareOf)))
      .orderBy(asc(parts.onshapeName), asc(parts.id));
    const list = [];
    // One at a time: each lays its drawing out, on a one-core server.
    for (const p of rows.slice(skip, skip + AT_ONCE)) list.push(await qaForClaude(p));
    return { parts: list, ...(rows.length > skip + AT_ONCE ? { next: { skip: skip + AT_ONCE, left: rows.length - skip - AT_ONCE } } : {}) };
  },
);

const words = (max: number) => z.string().trim().min(3).max(max).transform((s) => s.replace(/\s+/g, " "));

write(
  "set_qa_lines",
  { cap: "review", destructive: true },
  `Write your lines on parts' QA checklists: what this part needs checked that its list misses, and lines it doesn't need. They go on the checklist at once, marked with your name; approving the part's QA confirms them. For each part this replaces everything you wrote before that no QA confirmed, never a member's line, so send all of a part's lines together (empty lists take yours away). Few and concrete: things people do and can get wrong (a tap, a press fit, burrs, a hand-cut length, assembly), each passed or failed by looking, a gauge or the mating part. Never a size the machine cuts straight from the CAD, and nothing a line there already asks. Read get_qa_checklists first.`,
  z.object({
    parts: z
      .array(
        z.object({
          part_id: uuid,
          add: z
            .array(
              z.object({
                text: words(120).describe("What must be true, short: 'An M5 screw goes all the way in'."),
                why: words(240).describe("One sentence for a student: why it matters on this part."),
                place: z.array(z.string().max(120)).min(1).max(30).optional().describe("Where it is on the drawing: ids of a note, a dimension or holes. A note brings its holes."),
              }),
            )
            .max(MAX_ADDED)
            .default([]),
          take_off: z.array(z.object({ key: z.string().max(140), why: words(240) })).max(20).default([]).describe("Keys of team (t:) or drawing (d:) lines this part doesn't need."),
        }),
      )
      .min(1)
      .max(AT_ONCE),
  }),
  async ({ parts: input }, { member, aiName }) => {
    if (new Set(input.map((p) => p.part_id)).size !== input.length) throw new ToolError("The same part is listed twice.");
    const rows = new Map((await db.select().from(parts).where(inArray(parts.id, input.map((p) => p.part_id)))).map((p) => [p.id, p]));
    const list: ClaudeLines[] = [];
    const preview = [];
    for (const p of input) {
      const part = rows.get(p.part_id);
      if (!part) throw new ToolError(`Unknown part ${p.part_id}.`);
      const plan = await planClaudeLines(part, { add: p.add, takeOff: p.take_off });
      if ("error" in plan) throw new ToolError(`${nameOf(part)}: ${plan.error}`);
      list.push({ partId: part.id, add: p.add, takeOff: p.take_off });
      preview.push({ part: nameOf(part), add: plan.add.map((a) => a.text), take_off: plan.takeOff.map((t) => t.text), ...(plan.replaces.length ? { your_lines_now: plan.replaces } : {}) });
    }
    return {
      count: list.length,
      summary: `Wrote QA lines for ${list.length} ${list.length === 1 ? "part" : "parts"}`,
      preview,
      apply: async () => {
        await db.transaction((tx) => saveClaudeLines(tx, list, { memberId: member.id, aiName: aiName ?? "AI" }));
        return { saved: list.length };
      },
    };
  },
);
