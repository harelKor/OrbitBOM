import "server-only";
import { z } from "zod";
import { itemKey } from "@/lib/assembly/copies";
import { ALL_NEW, emptyGuide, MAX_JOB, MAX_SENTENCE, MAX_SHOTS, type StepGuide } from "@/lib/assembly/guide";
import { deleteStep, planSteps, proposePictures, reorderSteps, saveStep, StepError, type StepInput } from "@/lib/assembly/steps";
import { makeBook, stepTitle } from "@/lib/assembly/view";
import { loadAssembly, type AssemblyStep } from "@/lib/data/assembly";
import { ToolError, uuid, write } from "../registry";

// Claude's first draft of a system's assembly steps (plan/assembly-steps.md, Harel 2026-12-25). It
// writes drafts only: CAD approves or deletes each on the page, and a step they approved can't be
// changed from here, but for what it waits for and its job (`plan`, Harel 2027-01-01) and new pictures of it,
// which wait for CAD beside the old ones (`redraw`). Meant for `npm run cad -- steps` (.claude/skills/assembly-steps), which works out
// the cameras and movements from the 3D.

const vec = z.tuple([z.number(), z.number(), z.number()]);
const words = z.object({ en: z.string().max(MAX_SENTENCE).default(""), he: z.string().max(MAX_SENTENCE).default("") });
const item = z.string().min(1).max(299);
const camera = z.object({ target: vec, dir: vec, half: z.number().positive(), projection: z.enum(["ortho", "perspective"]) }).describe("In the 3D view's own frame (metres, Y up).");
const cut = z.object({ axis: z.enum(["x", "y", "z"]), at: z.number(), flip: z.boolean() });
const shot = z.object({
  text: words,
  camera: camera.nullable().default(null),
  moves: z.array(z.object({ items: z.array(item).min(1).max(500), path: z.array(vec).min(1).max(8), start: z.number().min(0).max(1), end: z.number().min(0).max(1), at: z.array(vec).max(3).default([]) })).max(30).default([]),
  cut: cut.nullable().default(null),
  turn: z.boolean().optional().describe("The build is turned over before this picture: the film swings round to it slowly and says \"Turn it over\". Its camera looks from the other side."),
  clear: z.array(item).max(500).default([]),
  hidden: z.array(item).max(500).default([]),
  labels: z.array(z.object({ item, at: vec, d: z.tuple([z.number(), z.number()]), text: words })).max(20).default([]),
});
const content = {
  title: z.string().trim().max(200).optional(),
  title_he: z.string().trim().max(200).optional(),
  text: z.string().max(4000).optional().describe("A longer note. Usually left out: the pictures' sentences say it."),
  parts: z.array(item).max(2000).optional().describe("What this step adds: part ids or part keys (every copy), or either with #<copy> for one copy."),
  brings_in_steps: z.array(z.string()).max(50).optional().describe("Earlier steps of the same column brought in whole: ids, or the ref of one added in this call."),
  shots: z.array(shot).max(MAX_SHOTS).optional(),
  tools: z.array(z.string().max(60)).max(20).optional(),
  check: words.optional(),
  warn: words.optional().describe("Watch out (red): the one mistake that is easy to make here and costly, said plainly. Only when there is one."),
  why: words.optional().describe("Why now: one short line on why this step comes at this point (\"before the side plate closes the way in\"). Only when it isn't plain."),
  flip: z.object({ item, axis: z.enum(["x", "y", "z"]), camera: camera.nullable(), cut: cut.nullable().default(null), ok: words, bad: words }).nullable().optional(),
};
const column = z.string().nullable().optional().describe("The sub-assembly whose column it is in: its code or name (one made earlier in this call too). Left out: the system's own column.");
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add_step"), ref: z.string().max(60).optional().describe("Your own name for it, to point at it later in this call."), in: column, before: z.string().optional().describe("Goes before this step (id or ref); at the end when left out."), ...content }),
  z.object({ action: z.literal("add_sub_assembly"), ref: z.string().max(60).optional(), before: z.string().optional(), name: z.string().trim().min(1).max(80), ...content }),
  z.object({ action: z.literal("add_system_step"), ref: z.string().max(60).optional(), before: z.string().optional(), system: uuid, ...content }),
  z.object({ action: z.literal("edit"), step: uuid, name: z.string().trim().min(1).max(80).optional(), ...content }),
  z.object({
    action: z.literal("redraw"),
    step: uuid.describe("An approved step. What you leave out stays as it is now; shots are all of its pictures, not only the changed ones."),
    title_he: content.title_he,
    shots: z.array(shot).min(1).max(MAX_SHOTS),
    tools: content.tools,
    check: content.check,
    warn: content.warn,
    why: content.why,
    flip: content.flip,
  }),
  z.object({ action: z.literal("delete"), step: uuid }),
  z.object({ action: z.literal("reorder"), in: column, steps: z.array(z.string()).min(1).max(500).describe("Every step of the column in its new order (ids or refs). Approved steps keep their order among themselves.") }),
  z.object({
    action: z.literal("plan"),
    steps: z
      .array(
        z.object({
          step: z.string().describe("Its id, or the ref of one added in this call."),
          needs: z.array(z.string()).max(200).nullable().optional().describe("The steps of the same column that must be built before it, ids or refs: only the ones it really waits for, so the rest can be built side by side. [] = it can start with nothing built; null = nobody knows, so it waits for every step before it. Left out: as it was."),
          job: z.object({ en: z.string().trim().min(1).max(MAX_JOB), he: z.string().trim().max(MAX_JOB).default("") }).nullable().optional().describe("What it is part of: what one pair takes to one bench (\"Gearbox\"). Steps of the system's own column with the same English name are one job on the build map. Not for steps inside a sub-assembly, which is a job by itself."),
        }),
      )
      .min(1)
      .max(500),
  }),
]);
type Content = { [K in keyof typeof content]?: z.infer<(typeof content)[K]> };

write(
  "draft_assembly_steps",
  { cap: "instruct", destructive: true },
  "Write the first draft of a system's assembly steps (or, with system_id null, of the robot's own column): steps with pictures, and sub-assemblies with their parts. Everything it adds is a draft: only the CAD Team sees it on the Assembly page, and it counts for nothing, until they approve it there. It edits, deletes and moves drafts only; a step already approved is changed on the page, with two exceptions: plan (what each step waits for, and its job on the build map) works on approved steps too and everyone sees it at once; redraw draws an approved step's pictures again (what somebody asked about, or what CAD changed: get_assembly_to_fix), and everyone keeps seeing the old ones until the CAD Team presses Use them on the page. Give every sentence in English and Hebrew. No torque values and no Loctite (the team doesn't want them). A sub-assembly's parts must be free (in no other sub-assembly). Changes apply in order.",
  z.object({ robot_id: uuid, system_id: uuid.nullable(), changes: z.array(change).min(1).max(300) }),
  async ({ robot_id, system_id, changes }, { member }) => {
    const data = await loadAssembly(robot_id, { drafts: true });
    const book = makeBook(data);
    const sys = system_id ? book.systems.find((s) => s.id === system_id) : null;
    if (system_id && !sys) throw new ToolError("That system isn't on this robot.");
    const place = sys?.name ?? "the robot";
    const parts = data.parts.filter((p) => !system_id || p.systemId === system_id);
    const keyOf = new Map(parts.flatMap((p) => [[p.id, p.key] as const, [p.key, p.key] as const]));
    const resolve = (i: string) => {
      if (i === ALL_NEW) return i;
      const key = keyOf.get(itemKey(i));
      if (!key) throw new ToolError(`Part ${i} isn't in ${place} (or left the BOM).`);
      return i.includes("#") ? `${key}#${i.slice(i.indexOf("#") + 1)}` : key;
    };
    const items = (list: string[]) => list.map(resolve);

    // Names used so far in this call: steps by ref, sub-assemblies by code or name.
    const refs = new Set<string>();
    const subs = new Map<string, string | null>(); // lower-case name or code → its code (null: made by this call)
    for (const x of sys?.subs ?? []) for (const k of [x.name.toLowerCase(), x.code]) subs.set(k, x.code);
    const subName = (ref: string | null | undefined) => {
      if (!ref) return null;
      if (!subs.has(ref.trim().toLowerCase())) throw new ToolError(`No sub-assembly "${ref}" in ${place}.`);
      return ref.trim().toLowerCase();
    };
    const mine = new Map(data.steps.filter((s) => (system_id ? s.systemId === system_id : !s.systemId)).map((s) => [s.id, s]));
    const known = (r: string) => {
      if (!refs.has(r) && !mine.has(r)) throw new ToolError(`No step "${r}" in ${place}.`);
      return r;
    };
    const draftOf = (id: string): AssemblyStep => {
      const s = mine.get(id);
      if (!s) throw new ToolError(`No step ${id} in ${place}.`);
      if (!s.draft) throw new ToolError(`"${stepTitle(book, s)}" is approved already. Change it on the Assembly page.`);
      return s;
    };
    // Which sub-assembly holds each item, so a draft never takes a part out of another.
    const held = new Map((data.subItems ?? []).filter((x) => x.systemId === system_id).map((x) => [x.item, x.code as string]));
    const free = (list: string[], own: string | null) => {
      const taken = list.find((i) => {
        const by = [...held].filter(([h]) => h === i || (itemKey(h) === itemKey(i) && (h === itemKey(h) || i === itemKey(i)))).map(([, c]) => c);
        return by.some((c) => c !== own);
      });
      if (taken) throw new ToolError(`${data.parts.find((p) => p.key === itemKey(taken))?.name ?? taken} is already in another sub-assembly.`);
    };

    type Made = { steps: Map<string, string>; subs: Map<string, string> };
    const guideOf = (c: Content, old: StepGuide | null | undefined): StepGuide => {
      const g = structuredClone(old ?? emptyGuide());
      if (c.title_he !== undefined) g.titleHe = c.title_he;
      // Changed pictures have no still until CAD's browser draws them.
      if (c.shots) g.shots = c.shots.map((s) => ({ ...s, id: crypto.randomUUID(), moves: s.moves.map((m) => ({ ...m, items: items(m.items) })), clear: items(s.clear), hidden: items(s.hidden), labels: s.labels.map((l) => ({ ...l, item: resolve(l.item) })), imageKey: null }));
      if (c.tools) g.tools = c.tools;
      if (c.check) g.check = c.check;
      if (c.warn) g.warn = c.warn;
      if (c.why) g.why = c.why;
      if (c.flip !== undefined) g.flip = c.flip && { ...c.flip, item: resolve(c.flip.item), okKey: null, badKey: null };
      return g;
    };
    const plan: { text: string; run: (made: Made) => Promise<void> }[] = [];
    const stepId = (r: string, made: Made) => made.steps.get(r) ?? r;
    const inputOf = (c: Content, kind: StepInput["kind"], old: AssemblyStep | null, name: string | null): ((made: Made) => Omit<StepInput, "systemId" | "subCode">) => {
      const list = c.parts && items(c.parts);
      const guide = guideOf(c, old?.guide);
      const bring = c.brings_in_steps?.map(known);
      const holds = kind === "sub" ? (list ?? [...held].filter(([, code]) => code === old?.subRef).map(([i]) => i)) : [];
      if (kind === "sub") free(holds, old?.subRef ?? null);
      return (made) => ({
        id: old?.id ?? null,
        kind,
        subRef: old?.subRef ?? null,
        systemRef: old?.systemRef ?? null,
        ...(kind === "sub" && { sub: { name: name!, partKeys: holds } }),
        title: c.title ?? old?.title ?? "",
        body: c.text ?? old?.body ?? "",
        critical: old?.critical ?? false,
        partKeys: kind === "sub" ? [] : (list ?? old?.partKeys ?? []),
        stepRefs: bring?.map((r) => stepId(r, made)) ?? old?.stepRefs ?? [],
        camera: guide.shots[0]?.camera ?? old?.camera ?? null,
        imageKey: guide.shots[0] ? guide.shots[0].imageKey : (old?.imageKey ?? null),
        guide,
      });
    };
    const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
    const said = (c: Content) => [c.parts && count(c.parts.length, "part item"), c.shots && count(c.shots.length, "picture")].filter(Boolean).join(", ");

    for (const c of changes) {
      if (c.action === "add_step" || c.action === "add_sub_assembly" || c.action === "add_system_step") {
        if (c.ref && (refs.has(c.ref) || mine.has(c.ref))) throw new ToolError(`Two steps are called "${c.ref}".`);
        const kind = c.action === "add_step" ? "step" : c.action === "add_sub_assembly" ? "sub" : "system";
        if (kind === "sub" && !sys) throw new ToolError("A sub-assembly goes in a system's column.");
        if (kind === "system" && sys) throw new ToolError("A system step goes in the robot's column (system_id null).");
        if (kind === "step" && !c.title) throw new ToolError("Give every step a title.");
        const col = c.action === "add_step" ? subName(c.in) : null;
        const name = c.action === "add_sub_assembly" ? c.name : null;
        if (name && subs.has(name.toLowerCase())) throw new ToolError(`${place} already has a sub-assembly "${name}".`);
        const system = c.action === "add_system_step" ? c.system : null;
        if (system && !book.systems.some((s) => s.id === system)) throw new ToolError("That system isn't on this robot.");
        const before = c.before === undefined ? null : known(c.before);
        const input = inputOf(c, kind, null, name);
        if (name) {
          subs.set(name.toLowerCase(), null);
          for (const i of items(c.parts ?? [])) held.set(i, `new:${name.toLowerCase()}`);
        }
        if (c.ref) refs.add(c.ref);
        const label = name ?? c.title ?? book.systemName(system!);
        plan.push({
          text: `Draft ${kind === "sub" ? "sub-assembly" : kind === "system" ? "system step" : "step"} "${label}"${col ? ` in ${c.action === "add_step" ? c.in : ""}` : ""}${said(c) ? ` (${said(c)})` : ""}`,
          run: async (made) => {
            const saved = await saveStep(robot_id, member.id, { ...input(made), ...(system && { systemRef: system }), systemId: system_id, subCode: col ? (subs.get(col) ?? made.subs.get(col) ?? "") : null, before: before && stepId(before, made), draft: true });
            made.steps.set(c.ref ?? `#${made.steps.size}`, saved.id);
            if (name && saved.subRef) made.subs.set(name.toLowerCase(), saved.subRef);
          },
        });
      } else if (c.action === "edit") {
        const old = draftOf(c.step);
        const name = old.kind === "sub" ? (c.name ?? book.subName(old.systemId!, old.subRef!)) : null;
        const input = inputOf(c, old.kind, old, name);
        plan.push({
          text: `Change draft "${stepTitle(book, old)}"${said(c) ? ` (${said(c)})` : ""}`,
          run: async (made) => void (await saveStep(robot_id, member.id, { ...input(made), systemId: old.systemId, subCode: old.subCode })),
        });
      } else if (c.action === "redraw") {
        const old = mine.get(c.step);
        if (!old) throw new ToolError(`No step ${c.step} in ${place}.`);
        if (old.draft) throw new ToolError(`"${stepTitle(book, old)}" is a draft: use edit.`);
        const guide = guideOf(c, old.guide);
        plan.push({ text: `New pictures for "${stepTitle(book, old)}" (${count(c.shots.length, "picture")}), for the CAD Team to look at`, run: () => proposePictures(robot_id, old.id, guide) });
      } else if (c.action === "delete") {
        const old = draftOf(c.step);
        const inner = old.kind === "sub" && old.subRef ? book.steps({ systemId: old.systemId, sub: old.subRef }) : [];
        if (inner.some((s) => !s.draft)) throw new ToolError(`"${stepTitle(book, old)}" holds approved steps. Delete it on the Assembly page.`);
        mine.delete(old.id);
        for (const s of inner) mine.delete(s.id);
        if (old.kind === "sub" && old.subRef) {
          for (const [k, code] of [...subs]) if (code === old.subRef) subs.delete(k);
          for (const [i, code] of [...held]) if (code === old.subRef) held.delete(i);
        }
        plan.push({ text: `Delete draft "${stepTitle(book, old)}"${inner.length ? ` and its ${count(inner.length, "step")}` : ""}`, run: () => deleteStep(robot_id, member.id, old.id) });
      } else if (c.action === "plan") {
        const steps = c.steps.map((s) => ({ id: known(s.step), needs: s.needs?.map(known) ?? s.needs, job: s.job }));
        plan.push({
          text: `What ${count(steps.length, "step")} wait for${steps.some((s) => s.job) ? ", and their jobs" : ""}`,
          run: (made) => planSteps(robot_id, system_id, steps.map((s) => ({ ...s, id: stepId(s.id, made), needs: s.needs?.map((r) => stepId(r, made)) ?? s.needs }))),
        });
      } else {
        const col = subName(c.in);
        const code = col ? subs.get(col) : null;
        const steps = c.steps.map(known);
        // What members already build from keeps its order.
        const now = code === undefined ? [] : book.steps({ systemId: system_id, sub: code }).filter((s) => !s.draft && mine.has(s.id)).map((s) => s.id);
        if (steps.filter((r) => now.includes(r)).join() !== now.join()) throw new ToolError("Approved steps keep their order. Move them on the Assembly page.");
        plan.push({
          text: `Order of ${c.in ?? place}: ${count(steps.length, "step")}`,
          run: (made) => reorderSteps(robot_id, system_id, col ? (code ?? made.subs.get(col) ?? "") : null, steps.map((r) => stepId(r, made))),
        });
      }
    }
    return {
      count: plan.length,
      summary: `Assembly drafts of ${place}: ${count(plan.length, "change")}`,
      state: [...mine.values()].map((s) => `${s.id}${s.draft ? "d" : ""}`).sort().join(),
      preview: { place, changes: plan.map((p) => p.text) },
      inSteps: { batchId: null },
      apply: async () => {
        const made: Made = { steps: new Map(), subs: new Map() };
        try {
          for (const p of plan) await p.run(made);
        } catch (err) {
          if (err instanceof StepError) throw new ToolError(err.message);
          throw err;
        }
        return { applied: plan.length, steps: Object.fromEntries(made.steps), next: "They are waiting on the Assembly page for the CAD Team to check, correct and approve." };
      },
    };
  },
);
