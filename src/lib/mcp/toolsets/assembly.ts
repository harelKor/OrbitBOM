import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { can, effectiveMode } from "@/components/shell/mode";
import { ASK_KINDS, askedOf } from "@/lib/assembly/asks";
import { CHANGE_WORDS } from "@/lib/assembly/drawn";
import { stepChanges } from "@/lib/assembly/drawnSave";
import { ROBOT } from "@/lib/assembly/groups";
import { saveStep, StepError, tickStep } from "@/lib/assembly/steps";
import { deleteSub, moveSubParts, renameSub } from "@/lib/assembly/subs";
import { rowsOf } from "@/lib/assembly/copySizes";
import { shotsOf } from "@/lib/assembly/guide";
import { makeBook, stepKeys, stepRefsOf, stepTitle } from "@/lib/assembly/view";
import { loadAssembly } from "@/lib/data/assembly";
import { robotScope } from "@/lib/robotScope";
import { read, uuid, write, ToolError } from "../registry";

const { assemblySteps, systems } = schema;

// The Assembly page (plan/assembly-guides.md): its steps and how far the build is, as text,
// ticking steps off, and making a system's sub-assemblies (each one a step). Writing other steps stays on the page (it
// needs the 3D).

read(
  "list_assembly_steps",
  "member",
  "A robot's assembly steps (the Assembly page): the robot's own column first (its steps in order; a step of kind system stands for a whole system and is done when all that system's steps are), then per system its steps in order and its sub-assemblies (each made by a sub-assembly step in its system's column, with its parts and steps). Each step: title, text, done (who, when), its parts, and the earlier steps (by number) it brings in whole. A step of kind sub_assembly stands for a whole sub-assembly; it's done when all that sub-assembly's steps are. The CAD Team also gets the drafts (draft: true: written by Claude, not approved yet, unseen by everyone else). robot_id from list_robots; system_id narrows it to one system. details: true adds, for a script or to edit drafts, each step's part items (part keys, or <key>#<copy> for one copy), text in Hebrew, pictures, tools, check line and when it was last changed.",
  z.object({ robot_id: uuid, system_id: uuid.optional(), details: z.boolean().optional() }),
  async ({ robot_id, system_id, details }, { member }) => {
    const data = await loadAssembly(robot_id, { drafts: can(effectiveMode(member), "instruct") });
    const changed = new Map(details && data.steps.length ? (await db.select({ id: assemblySteps.id, at: assemblySteps.updatedAt }).from(assemblySteps).where(inArray(assemblySteps.id, data.steps.map((s) => s.id)))).map((r) => [r.id, r.at.toISOString()]) : []);
    const book = makeBook(data);
    // Parts with how many copies: every one, or the single copies picked (Harel, 2026-12-21).
    const parts = (items: string[], systemId: string | null) => rowsOf(data, items, systemId).map(({ part, copies }) => ({ p: part, n: copies ?? part.qty }));
    const steps = (systemId: string | null, sub: string | null) => {
      const list = book.steps({ systemId, sub });
      return list.map((s, i) => ({
        id: s.id,
        n: i + 1,
        kind: s.kind === "sub" ? "sub_assembly" : s.kind,
        title: stepTitle(book, s),
        text: s.body || null,
        draft: s.draft || undefined,
        done: book.done(s),
        ticked: s.tick,
        sub_assembly: s.kind === "sub" ? s.subRef : undefined,
        system_id: s.kind === "system" ? s.systemRef : undefined,
        // The build map (lib/assembly/jobs.ts): what it is part of, and the numbers of the steps it waits for.
        job: s.job?.en,
        after_steps: s.needs ? s.needs.flatMap((id) => (list.findIndex((x) => x.id === id) + 1) || []) : undefined,
        brings_in_steps: s.stepRefs.length ? stepRefsOf(book, list, s).map((r) => r.n) : undefined,
        parts: s.kind !== "step" ? undefined : parts(stepKeys(book, s), s.systemId).map(({ p, n }) => ({ id: p.id, name: p.name, part_number: p.number, quantity: n, cots: p.cots })),
        ...(details && {
          items: s.kind === "step" ? s.partKeys : undefined,
          title_he: s.guide?.titleHe || undefined,
          changed_at: changed.get(s.id),
          shots: shotsOf(s).map((x) => ({ text: x.text, camera: x.camera, moves: x.moves, cut: x.cut, clear: x.clear, hidden: x.hidden, labels: x.labels, ...(x.turn && { turn: true }) })),
          tools: s.guide?.tools,
          check: s.guide?.check,
          warn: s.guide?.warn,
          why: s.guide?.why,
          flip: s.guide?.flip ? { item: s.guide.flip.item, axis: s.guide.flip.axis, camera: s.guide.flip.camera, cut: s.guide.flip.cut, ok: s.guide.flip.ok, bad: s.guide.flip.bad } : undefined,
        }),
      }));
    };
    const out = book.systems
      .filter((s) => !system_id || s.id === system_id)
      .map((s) => ({
        system_id: s.id,
        system: s.name,
        progress: book.progress({ systemId: s.id, sub: null }),
        steps: steps(s.id, null),
        sub_assemblies: s.subs.map((x) => ({
          code: x.code,
          name: x.name,
          parts: parts(x.keys, s.id).map(({ p, n }) => ({ id: p.id, name: p.name, part_number: p.number, quantity: n })),
          ...(details && { items: x.keys }),
          progress: book.progress({ systemId: s.id, sub: x.code }),
          steps: steps(s.id, x.code),
        })),
      }));
    if (system_id && !out.length) throw new ToolError("That system isn't on this robot.");
    return system_id ? out : { robot: { progress: book.progress(ROBOT), steps: steps(null, null) }, systems: out };
  },
);

read(
  "get_assembly_to_fix",
  "instruct",
  "The approved assembly steps whose pictures need a look, before writing anything new: pictures a builder pressed \"?\" on (what wasn't clear: Can't see it, Which part?, Doesn't fit, Wrong order, and how many asked), steps whose parts CAD changed since their pictures were drawn (new shape, moved, another amount, not in the 3D any more), and steps whose redrawn pictures already wait for the CAD Team. Draw them again with draft_assembly_steps, action redraw. robot_id from list_robots; system_id narrows it to one system.",
  z.object({ robot_id: uuid, system_id: uuid.optional() }),
  async ({ robot_id, system_id }) => {
    const data = await loadAssembly(robot_id, { drafts: true, working: true });
    const book = makeBook(data);
    const changes = await stepChanges(robot_id, data, false);
    const steps = data.steps.flatMap((s) => {
      if (s.draft || (system_id && s.systemId !== system_id)) return [];
      const asked = shotsOf(s).flatMap((x, i) => askedOf(data.asks?.[s.id] ?? [], x.id).map((a) => ({ picture: i + 1, sentence: x.text, what: ASK_KINDS[a.kind], how_many: a.n })));
      const changed = (changes[s.id] ?? []).map((c) => ({ part: c.name, what: CHANGE_WORDS[c.how] }));
      if (!asked.length && !changed.length && !s.next) return [];
      return [{
        id: s.id,
        n: book.steps({ systemId: s.systemId, sub: s.subCode }).indexOf(s) + 1,
        title: stepTitle(book, s),
        system: s.systemId ? book.systemName(s.systemId) : null,
        system_id: s.systemId,
        sub_assembly: s.subCode && s.systemId ? book.subName(s.systemId, s.subCode) : undefined,
        asked: asked.length ? asked : undefined,
        changed_in_cad: changed.length ? changed : undefined,
        new_pictures_wait: s.next ? true : undefined,
      }];
    });
    return { steps };
  },
);

write(
  "tick_assembly_steps",
  { cap: "work", destructive: true },
  "Mark assembly steps done (or not done, with done: false), as ticking them on the Assembly page. A step's parts that are in stock are counted into the robot with it (In Robot), and taken out again when it is unticked. Step ids from list_assembly_steps. Any member with a team may. A sub_assembly or system step with steps of its own is done by ticking those.",
  z.object({ step_ids: z.array(uuid).min(1).max(100), done: z.boolean().optional() }),
  async ({ step_ids, done = true }, { member }) => {
    // A step of a system's column or of the robot's own column (system_id null).
    const robotId = sql<string>`coalesce(${assemblySteps.robotId}, ${systems.robotId})`;
    const rows = await db
      .select({ id: assemblySteps.id, title: assemblySteps.title, robotId, system: systems.name, kind: schema.robots.kind, robot: schema.robots.name })
      .from(assemblySteps)
      .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
      .innerJoin(schema.robots, eq(schema.robots.id, robotId))
      .where(inArray(assemblySteps.id, step_ids));
    // "Robot B · Intake" on Robot A / Robot B (Harel, 2026-12-16): they share the CAD as branches.
    const where = [...new Set(rows.flatMap((r) => robotScope(r.kind) ?? []))].sort();
    return {
      count: rows.length,
      summary: `Marked ${rows.length} assembly ${rows.length === 1 ? "step" : "steps"} ${done ? "done" : "not done"}${where.length ? ` on ${where.join(", ")}` : ""}`,
      preview: rows.map((r) => ({ id: r.id, system: r.system ? (robotScope(r.kind, r.system) ?? r.system) : `${r.robot} (whole robot)`, step: r.title })),
      inSteps: { batchId: null },
      apply: async () => {
        try {
          const parts = new Set<string>();
          for (const r of rows) for (const p of (await tickStep(r.robotId, member.id, r.id, done, "mcp")).add) parts.add(p.id);
          return { ticked: rows.length, done, [done ? "parts_into_robot" : "parts_out_of_robot"]: parts.size };
        } catch (err) {
          if (err instanceof StepError) throw new ToolError(err.message);
          throw err;
        }
      },
    };
  },
);

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: z.string().trim().min(1).max(80), part_ids: z.array(uuid).max(500).optional() }),
  z.object({ action: z.literal("rename"), sub_assembly: z.string(), name: z.string().trim().min(1).max(80) }),
  z.object({ action: z.literal("delete"), sub_assembly: z.string() }),
  z.object({ action: z.literal("move_parts"), part_ids: z.array(uuid).min(1).max(500), to: z.string().nullable().describe("A sub-assembly's code or name; null takes the parts out of any sub-assembly.") }),
]);

write(
  "edit_sub_assemblies",
  { cap: "instruct", destructive: true },
  "Make, rename or delete a system's sub-assemblies on the Assembly page, and put parts in them. A sub-assembly is a step in its system's column (Harel, 2026-12-20): create adds that step at the end of the column (move it on the page), delete deletes the step, the sub-assembly and its own steps (the preview counts them; an admin can bring them back from Settings → Recently deleted for 30 days); its parts go back to the system. As the page's Edit steps: the CAD Team (or admins in Edit). Changes apply in order. A sub-assembly is named by its code or name (from list_assembly_steps); a part by its id (list_assembly_steps or list_parts), and is in at most one sub-assembly (moving it takes it out of the other).",
  z.object({ robot_id: uuid, system_id: uuid, changes: z.array(change).min(1).max(50) }),
  async ({ robot_id, system_id, changes }, { member }) => {
    const data = await loadAssembly(robot_id, { drafts: true });
    const book = makeBook(data);
    const sys = book.systems.find((s) => s.id === system_id);
    if (!sys) throw new ToolError("That system isn't on this robot.");
    const keyOf = new Map(data.parts.filter((p) => p.systemId === system_id).map((p) => [p.id, p.key]));
    const nameOfKey = new Map(data.parts.filter((p) => p.systemId === system_id).map((p) => [p.key, p.name]));
    // Names known so far: the existing sub-assemblies, then the ones this call makes (by name).
    const known = sys.subs.map((x) => ({ code: x.code as string | null, name: x.name }));
    const find = (ref: string) => {
      const r = ref.trim().toLowerCase();
      const hit = known.find((x) => x.code === r) ?? known.find((x) => x.name.toLowerCase() === r);
      if (!hit) throw new ToolError(`No sub-assembly "${ref}" in ${sys.name}.`);
      return hit;
    };
    const keys = (ids: string[]) =>
      ids.map((id) => {
        const k = keyOf.get(id);
        if (!k) throw new ToolError(`Part ${id} isn't in ${sys.name} (or left the BOM).`);
        return k;
      });
    const plan: { text: string; run: (made: Map<string, string>) => Promise<void> }[] = [];
    // A sub-assembly made earlier in this call gets its code only when it's saved.
    const codeOf = (x: { code: string | null; name: string }, made: Map<string, string>) => x.code ?? made.get(x.name) ?? "";
    for (const c of changes) {
      if (c.action === "create") {
        if (known.some((x) => x.name.toLowerCase() === c.name.toLowerCase())) throw new ToolError(`${sys.name} already has a sub-assembly "${c.name}".`);
        const ks = keys(c.part_ids ?? []);
        known.push({ code: null, name: c.name });
        plan.push({
          text: `New sub-assembly "${c.name}"${ks.length ? ` with ${ks.length} part${ks.length === 1 ? "" : "s"}` : ""} (a step at the end of ${sys.name})`,
          run: async (made) => {
            const { subRef } = await saveStep(robot_id, member.id, { systemId: system_id, subCode: null, kind: "sub", subRef: null, sub: { name: c.name, partKeys: ks }, title: "", body: "", critical: false, partKeys: [], camera: null, imageKey: null });
            if (subRef) made.set(c.name, subRef);
          },
        });
      } else if (c.action === "rename") {
        const x = find(c.sub_assembly);
        plan.push({ text: `Rename "${x.name}" to "${c.name}"`, run: (made) => renameSub(robot_id, system_id, codeOf(x, made), c.name) });
      } else if (c.action === "delete") {
        const x = find(c.sub_assembly);
        known.splice(known.indexOf(x), 1);
        const n = x.code ? book.steps({ systemId: system_id, sub: x.code }).length : 0;
        plan.push({
          text: `Delete "${x.name}"${n ? ` and its ${n} step${n === 1 ? "" : "s"}` : ""}`,
          run: (made) => deleteSub(robot_id, system_id, codeOf(x, made), member.id),
        });
      } else {
        const to = c.to === null ? null : find(c.to);
        const ks = keys(c.part_ids);
        plan.push({
          text: `${to ? `Into "${to.name}"` : "Out of any sub-assembly"}: ${ks.map((k) => nameOfKey.get(k)).join(", ")}`,
          run: (made) => moveSubParts(robot_id, system_id, ks, to ? codeOf(to, made) : null),
        });
      }
    }
    return {
      count: changes.length,
      summary: `Sub-assemblies of ${sys.name}: ${plan.length} change${plan.length === 1 ? "" : "s"}`,
      preview: { system: sys.name, changes: plan.map((p) => p.text) },
      inSteps: { batchId: null },
      apply: async () => {
        const made = new Map<string, string>();
        try {
          for (const p of plan) await p.run(made);
        } catch (err) {
          if (err instanceof StepError) throw new ToolError(err.message);
          throw err;
        }
        return { applied: plan.length };
      },
    };
  },
);
