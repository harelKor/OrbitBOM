// QA checklists (Harel, 2026-12-17): before a CAD member approves a part's QA, every line of its
// checklist must pass. The lines come from three places:
// - the team's list (Settings → QA checklists), each line with a rule saying which parts it is for:
//   its type (plate, tube, turned, print, bought: lib/parts/kind.ts), made or bought, the machines
//   it went through, the inventory category of its material (made) or of the item it is (bought);
// - lines added to the one part in its window;
// - its drawing's overall sizes, toleranced sizes and fits, and whatever else is marked "Check at
//   QA" there (lib/drawing/checks.ts), reading what the drawing shows.
// A failed QA sends the part to Reproduction (made again from zero) or Secondary Production
// (changed, then released again), the checker's choice; a bought part is ordered again. Only some
// of the pieces can fail (Harel, 2026-12-24): fail.ts. Pure: the server and the window share it.

import type { QaCheckedItem, QaRule } from "@/db/schema";
import { KIND_LABELS, type PartKind } from "@/lib/parts/kind";
import { processMachines, stageOf, type StatusInput } from "@/lib/status";

export const FAIL_OUTCOMES = ["Reproduction", "Secondary Production", "In Order List"] as const;
export type QaFailOutcome = (typeof FAIL_OUTCOMES)[number];
export type QaOutcome = "approved" | QaFailOutcome;

export type TemplateLine = { id: string; text: string; measure: boolean; rule: QaRule };
export type PartLine = { id: string; text: string; measure: boolean };
export type DrawingLine = { id: string; text: string; name?: string };

// One line to check. `every`: a team line for more than this part's type. `nominal`: what the drawing says (a measured line's size to hit).
export type QaLine = { key: string; text: string; measure: boolean; nominal?: string; from: "list" | "part" | "drawing"; every?: boolean };
export type QaAnswer = { pass: boolean; value?: string };

// What the rules look at: the part's type, the machines whose work this QA checks, and its
// inventory item's category (and that category's group), whether it's the last QA, and whether it
// has a drawing.
export type QaContext = { cots: boolean; machines: string[]; category: string | null; group: string | null; kind: PartKind | null; final: boolean; drawing: boolean };

// The QA a part is at: its final one, one before an added process ("before P3"), or a bought
// part's arrival.
export function qaStage(part: StatusInput): string {
  if (part.classification === "cots") return "bought";
  const s = stageOf(part);
  return s.midQa ? `before P${s.index + 1}` : "final";
}

// The machines whose work this QA checks: every process before it (all of them at the last QA).
export function checkedMachines(part: StatusInput): string[] {
  if (part.classification === "cots") return [];
  const all = processMachines(part);
  const s = stageOf(part);
  return s.midQa ? all.slice(0, s.index) : all;
}

export function ruleMatches(rule: QaRule, ctx: QaContext): boolean {
  if (rule.type === "made" && ctx.cots) return false;
  if (rule.type === "cots" && !ctx.cots) return false;
  if (rule.kinds?.length && !(ctx.kind && rule.kinds.includes(ctx.kind))) return false;
  if ((rule.final || rule.drawing) && !ctx.final) return false;
  if (rule.drawing && !ctx.drawing) return false;
  if (rule.machines?.length && !rule.machines.some((m) => ctx.machines.includes(m))) return false;
  const kinds = [...(rule.groups ?? []), ...(rule.categories ?? [])];
  // Groups and categories are one field: a part in any of them matches.
  if (kinds.length && !((ctx.group && rule.groups?.includes(ctx.group)) || (ctx.category && rule.categories?.includes(ctx.category)))) return false;
  return true;
}

// A rule for some parts only (a type, a machine, a kind of item), not for every made or bought one.
const narrow = (r: QaRule) => !!(r.kinds?.length || r.machines?.length || r.groups?.length || r.categories?.length);

// A team line that measures the same thing as one of the drawing's own dimensions: it's asked once,
// with the drawing's size beside it.
const SAME_SIZE: Record<string, string> = { "Plate thickness": "dim:thickness", Length: "dim:length" };

// The part's checklist: the team's lines its rules pick, in their order, then the part's own,
// then its drawing's. A drawing's marked sizes are checked at the last QA only, when the part is
// finished; a bought part has no drawing lines.
export function checklist({
  ctx,
  stage,
  team,
  own,
  drawing,
}: {
  ctx: QaContext;
  stage: string;
  team: TemplateLine[];
  own: PartLine[];
  drawing: DrawingLine[];
}): QaLine[] {
  const sizes = new Map(stage === "final" ? drawing.map((d) => [d.id, d.text]) : []);
  const taken = new Set<string>();
  const lines = team
    .filter((t) => ruleMatches(t.rule, ctx))
    .map((t): QaLine => {
      const dim = t.measure ? SAME_SIZE[t.text] : undefined;
      const nominal = dim && sizes.get(dim);
      if (nominal) taken.add(dim);
      return { key: `t:${t.id}`, text: t.text, measure: t.measure, ...(nominal ? { nominal } : {}), from: "list", ...(narrow(t.rule) ? {} : { every: true }) };
    });
  return [
    // The general lines first, then the part type's.
    ...lines.filter((l) => l.every),
    ...lines.filter((l) => !l.every),
    ...own.map((p): QaLine => ({ key: `p:${p.id}`, text: p.text, measure: p.measure, from: "part" })),
    ...(stage === "final" ? drawing.filter((d) => !taken.has(d.id)).map((d): QaLine => ({ key: `d:${d.id}`, text: d.name ?? d.text, measure: true, nominal: d.text, from: "drawing" })) : []),
  ];
}

// The smallest and largest size a drawing's label allows, from the number its tolerance is written
// right after ("Ø8 ±0.05", "120 +0.1/−0.05"). Null when it has none, or it can't be read (a fit, inches).
export function sizeLimits(label: string | undefined): [number, number] | null {
  if (!label || /["″]|\binch|\bin\b/i.test(label)) return null;
  const num = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
  const found = [...label.matchAll(new RegExp(String.raw`(?<![\d./-])${num}\s*(?:mm|°)?(?:\s*±\s*${num}|\s+([+−-]?)${num}\s*/\s*([+−-]?)${num})(?![\d./])`, "g"))];
  if (found.length !== 1) return null;
  const [, size, both, s1, a, s2, b] = found[0];
  const at = Number(size);
  if (both !== undefined) return [at - Number(both), at + Number(both)];
  // "0" is the only one written without a sign.
  if ((!s1 && Number(a)) || (!s2 && Number(b)) || (!s1 && !s2)) return null;
  const by = [s1 === "+" ? Number(a) : -Number(a), s2 === "+" ? Number(b) : -Number(b)];
  return [at + Math.min(...by), at + Math.max(...by)];
}

// The sizes a member typed ("119.9", "8,02 mm", "8.01, 8.03"), or null when it isn't only sizes.
export function typedSizes(value: string): number[] | null {
  const text = value.replace(/(\d),(\d)/g, "$1.$2").replace(/[Ø⌀°]|mm/gi, " ").trim();
  return /^(?:\d+(?:\.\d+)?|\.\d+)(?:(?:\s*[/;,–-]\s*|\s+)(?:\d+(?:\.\d+)?|\.\d+))*$/.test(text) ? text.split(/[\s/;,–-]+/).map(Number) : null;
}

const shortSize = (n: number) => String(Number(n.toFixed(3)));

// Strict (Harel, 2026-12-17): approved only when every line passed, and each measured line has
// the size typed, inside its drawing's tolerance when both can be read (2026-12-25). Returns the first line that stops it, or null.
export function approveBlocker(lines: QaLine[], answers: Record<string, QaAnswer | undefined>): string | null {
  for (const l of lines) {
    const a = answers[l.key];
    if (!a?.pass) return `"${l.text}" isn't ticked as passed.`;
    if (l.measure && !a.value?.trim()) return `Type what "${l.text}" measured.`;
    const limits = l.measure ? sizeLimits(l.nominal) : null;
    if (limits && typedSizes(a.value!)?.some((n) => n < limits[0] - 1e-6 || n > limits[1] + 1e-6))
      return `"${l.text}" measured ${a.value!.trim()}, outside its tolerance (${shortSize(limits[0])} to ${shortSize(limits[1])}).`;
  }
  return null;
}

// The lines as they were checked, kept with the QA so a later edit of the list doesn't change it.
export function checkedItems(lines: QaLine[], answers: Record<string, QaAnswer | undefined>): QaCheckedItem[] {
  return lines.map((l) => {
    const a = answers[l.key];
    const value = a?.value?.trim().slice(0, 60);
    return { key: l.key, text: l.text, ...(l.measure ? { measure: true } : {}), ...(l.nominal ? { nominal: l.nominal } : {}), pass: !!a?.pass, ...(value ? { value } : {}) };
  });
}

// How a rule reads on Settings, beyond the part type its section already names: "Laser, CNC · Belts".
export function ruleText(rule: QaRule, names: { machine: (id: string) => string; group: (id: string) => string; category: (id: string) => string }): string {
  const parts = [
    rule.type === "made" ? "Made parts" : rule.type === "cots" ? "Bought parts" : null,
    rule.kinds?.length ? rule.kinds.map((k) => KIND_LABELS[k]).join(", ") : null,
    rule.machines?.length ? rule.machines.map(names.machine).join(", ") : null,
    [...(rule.groups ?? []).map(names.group), ...(rule.categories ?? []).map(names.category)].join(", ") || null,
    rule.drawing ? "With a drawing" : rule.final ? "Last QA" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Every part";
}
