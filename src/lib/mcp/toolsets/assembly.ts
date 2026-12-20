import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { nextCode, ROBOT } from "@/lib/assembly/groups";
import { StepError, tickStep } from "@/lib/assembly/steps";
import { saveSubs } from "@/lib/assembly/subs";
import { makeBook, stepKeys, stepRefsOf, stepTitle } from "@/lib/assembly/view";
import { loadAssembly } from "@/lib/data/assembly";
import { robotScope } from "@/lib/robotScope";
import { read, uuid, write, ToolError } from "../registry";

const { assemblySteps, systems } = schema;

// The Assembly page (plan/assembly-guides.md): its steps and how far the build is, as text,
// ticking steps off, and making a system's sub-assemblies. Writing steps stays on the page (it
// needs the 3D).

read(
  "list_assembly_steps",
  "member",
  "A robot's assembly steps (the Assembly page): the robot's own column first (its steps in order; a step of kind system stands for a whole system and is done when all that system's steps are), then per system its steps in order and its sub-assemblies (made by the team on the page, each with its parts and steps). Each step: title, text, critical, done (who, when), its parts, and the earlier steps (by number) it brings in whole. A step of kind sub_assembly stands for a whole sub-assembly; it's done when all that sub-assembly's steps are. robot_id from list_robots; system_id narrows it to one system.",
  z.object({ robot_id: uuid, system_id: uuid.optional() }),
  async ({ robot_id, system_id }) => {
    const data = await loadAssembly(robot_id);
    const book = makeBook(data);
    const partByKey = new Map(data.parts.map((p) => [p.key, p]));
    const part = (k: string) => partByKey.get(k) ?? [];
    const steps = (systemId: string | null, sub: string | null) => {
      const list = book.steps({ systemId, sub });
      return list.map((s, i) => ({
        id: s.id,
        n: i + 1,
        kind: s.kind === "sub" ? "sub_assembly" : s.kind,
        title: stepTitle(book, s),
        text: s.body || null,
        critical: s.critical,
        done: book.done(s),
        ticked: s.tick,
        sub_assembly: s.kind === "sub" ? s.subRef : undefined,
        system_id: s.kind === "system" ? s.systemRef : undefined,
        brings_in_steps: s.stepRefs.length ? stepRefsOf(book, list, s).map((r) => r.n) : undefined,
        parts: s.kind !== "step" ? undefined : stepKeys(book, s).flatMap(part).map((p) => ({ id: p.id, name: p.name, part_number: p.number, quantity: p.qty, cots: p.cots })),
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
          parts: x.keys.flatMap(part).map((p) => ({ id: p.id, name: p.name, part_number: p.number })),
          progress: book.progress({ systemId: s.id, sub: x.code }),
          steps: steps(s.id, x.code),
        })),
      }));
    if (system_id && !out.length) throw new ToolError("That system isn't on this robot.");
    return system_id ? out : { robot: { progress: book.progress(ROBOT), steps: steps(null, null) }, systems: out };
  },
);

write(
  "tick_assembly_steps",
  { cap: "work", destructive: true },
  "Mark assembly steps done (or not done, with done: false), as ticking them on the Assembly page. Step ids from list_assembly_steps. Any member with a team may. A sub_assembly or system step with steps of its own is done by ticking those.",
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
      apply: async () => {
        try {
          for (const r of rows) await tickStep(r.robotId, member.id, r.id, done);
        } catch (err) {
          if (err instanceof StepError) throw new ToolError(err.message);
          throw err;
        }
        return { ticked: rows.length, done };
      },
    };
  },
);

const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name: z.string().trim().min(1).max(80), part_ids: z.array(uuid).max(500).optional() }),
  z.object({ action: z.literal("rename"), sub_assembly: z.string(), name: z.string().trim().min(1).max(80) }),
  z.object({ action: z.literal("delete"), sub_assembly: z.string() }),
  z.object({ action: z.literal("move_parts"), part_ids: z.array(uuid).min(1).max(500), to: z.string().nullable().describe("A sub-assembly's code or name; null takes the parts out of any sub-assembly.") }),
  z.object({ action: z.literal("reorder"), order: z.array(z.string()).min(1).describe("Every sub-assembly's code or name, in the new order.") }),
]);

write(
  "edit_sub_assemblies",
  { cap: "instruct", destructive: true },
  "Make, rename, reorder or delete a system's sub-assemblies on the Assembly page, and put parts in them (Harel, 2026-12-20: the team makes them; they aren't read from part numbers). As the page's Sub-assemblies panel: the CAD Team (or admins in Edit). Changes apply in order. A sub-assembly is named by its code or name (from list_assembly_steps); a part by its id (list_assembly_steps or list_parts), and is in at most one sub-assembly. Deleting one deletes its steps too (the preview counts them); its parts go back to the system.",
  z.object({ robot_id: uuid, system_id: uuid, changes: z.array(change).min(1).max(50) }),
  async ({ robot_id, system_id, changes }) => {
    const data = await loadAssembly(robot_id);
    const book = makeBook(data);
    const sys = book.systems.find((s) => s.id === system_id);
    if (!sys) throw new ToolError("That system isn't on this robot.");
    const keyOf = new Map(data.parts.filter((p) => p.systemId === system_id).map((p) => [p.id, p.key]));
    const nameOfKey = new Map(data.parts.filter((p) => p.systemId === system_id).map((p) => [p.key, p.name]));
    const subs = sys.subs.map((x) => ({ code: x.code, name: x.name, isNew: false }));
    const of: Record<string, string> = Object.fromEntries(sys.subs.flatMap((x) => x.keys.map((k) => [k, x.code])));
    const find = (ref: string) => {
      const r = ref.trim().toLowerCase();
      const hit = subs.find((x) => x.code === r) ?? subs.find((x) => x.name.toLowerCase() === r);
      if (!hit) throw new ToolError(`No sub-assembly "${ref}" in ${sys.name}.`);
      return hit;
    };
    const keys = (ids: string[]) =>
      ids.map((id) => {
        const k = keyOf.get(id);
        if (!k) throw new ToolError(`Part ${id} isn't in ${sys.name} (or left the BOM).`);
        return k;
      });
    const done: string[] = [];
    for (const c of changes) {
      if (c.action === "create") {
        const code = nextCode([...subs.map((x) => x.code), ...sys.subs.map((x) => x.code)]);
        subs.push({ code, name: c.name, isNew: true });
        for (const k of keys(c.part_ids ?? [])) of[k] = code;
        done.push(`New sub-assembly "${c.name}"${c.part_ids?.length ? ` with ${c.part_ids.length} part${c.part_ids.length === 1 ? "" : "s"}` : ""}`);
      } else if (c.action === "rename") {
        const x = find(c.sub_assembly);
        done.push(`Rename "${x.name}" to "${c.name}"`);
        x.name = c.name;
      } else if (c.action === "delete") {
        const x = find(c.sub_assembly);
        subs.splice(subs.indexOf(x), 1);
        for (const [k, code] of Object.entries(of)) if (code === x.code) delete of[k];
        const n = x.isNew ? 0 : book.steps({ systemId: system_id, sub: x.code }).length + book.steps({ systemId: system_id, sub: null }).filter((s) => s.kind === "sub" && s.subRef === x.code).length;
        done.push(`Delete "${x.name}"${n ? ` and its ${n} step${n === 1 ? "" : "s"}` : ""}`);
      } else if (c.action === "move_parts") {
        const to = c.to === null ? null : find(c.to);
        const ks = keys(c.part_ids);
        for (const k of ks) {
          if (to) of[k] = to.code;
          else delete of[k];
        }
        done.push(`${to ? `Into "${to.name}"` : "Out of any sub-assembly"}: ${ks.map((k) => nameOfKey.get(k)).join(", ")}`);
      } else {
        const order = c.order.map(find);
        if (new Set(order).size !== subs.length) throw new ToolError("reorder needs every sub-assembly once.");
        subs.splice(0, subs.length, ...order);
        done.push(`Order: ${order.map((x) => x.name).join(", ")}`);
      }
    }
    return {
      count: changes.length,
      summary: `Sub-assemblies of ${sys.name}: ${done.length} change${done.length === 1 ? "" : "s"}`,
      preview: { system: sys.name, changes: done, sub_assemblies_after: subs.map((x) => ({ name: x.name, parts: Object.values(of).filter((c) => c === x.code).length })) },
      apply: async () => {
        try {
          const r = await saveSubs(robot_id, system_id, { subs, parts: of });
          return { saved: subs.length, deleted_sub_assemblies: r.deletedSubs, deleted_steps: r.deletedSteps };
        } catch (err) {
          if (err instanceof StepError) throw new ToolError(err.message);
          throw err;
        }
      },
    };
  },
);
