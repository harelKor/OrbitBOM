// QA checklists (Harel, 2026-12-17): before a CAD member approves a part's QA, every line of its
// checklist must pass. The lines come from three places:
// - the team's list (Settings → QA checklists), each line with a rule saying which parts it is for:
//   its type (plate, tube, turned, print, bought: lib/parts/kind.ts), made or bought, the machines
//   it went through, the inventory category of its material (made) or of the item it is (bought);
// - the one part's own: added in its window, or written by Claude (plan/qa-beside-drawing.md), which
//   may also take off a line the part doesn't need;
// - its drawing's thickness, toleranced sizes and fits, and whatever else is marked "Check at
//   QA" there (lib/drawing/checks.ts), reading what the drawing shows.
// Each line is Pass or Fail, nothing is typed (Harel, 2026-12-27).
// A prototype's part has none of them, only PROTOTYPE_LINE (Harel, 2026-12-31).
// A failed QA sends the part to Reproduction (made again from zero) or Secondary Production
// (changed, then released again), the checker's choice; a bought part is ordered again. Only some
// of the pieces can fail (Harel, 2026-12-24): fail.ts. Pure: the server and the window share it.

import type { QaCheckedItem, QaRule } from "@/db/schema";
import { KIND_LABELS, type PartKind } from "@/lib/parts/kind";
import { processMachines, stageOf, type StatusInput } from "@/lib/status";

export const FAIL_OUTCOMES = ["Reproduction", "Secondary Production", "In Order List"] as const;
export type QaFailOutcome = (typeof FAIL_OUTCOMES)[number];
export type QaOutcome = "approved" | QaFailOutcome;

export type TemplateLine = { id: string; text: string; rule: QaRule };
// `ai`: Claude wrote it; `old`: for a shape the part no longer has.
export type LineAi = { name: string; why: string | null; old?: boolean };
export type PartLine = { id: string; text: string; place?: string[] | null; ai?: LineAi };
export type DrawingLine = { id: string; text: string; name?: string };

// One line to check. `nominal`: what the drawing says, the size to hit. `place`: the dimensions,
// notes or holes it is about on the drawing (places.ts).
export type QaLine = { key: string; text: string; nominal?: string; from: "list" | "part" | "drawing"; place?: string[]; ai?: LineAi };
// Its size as shown beside it: "6.7 mm". Undefined when its words already say it.
export const sizeOf = (l: Pick<QaLine, "text" | "nominal">) => (!l.nominal || l.nominal === l.text ? undefined : /^[\d.]+$/.test(l.nominal) ? `${l.nominal} mm` : l.nominal);
// All a prototype's part is asked, as one button: it's made to learn something, then thrown away
// (Harel, 2026-12-31). Kept with its QA like any line.
export const PROTOTYPE_LINE: QaLine = { key: "proto:good", text: "Good enough to test", from: "list" };
// `seen`: the line as it was when answered (lineSeen). A Pass is for that size and tolerance: once the
// drawing says another, the line is open again.
export type QaAnswer = { pass: boolean; seen?: string };
export const lineSeen = (l: Pick<QaLine, "text" | "nominal">) => (l.nominal ? `${l.text}\n${l.nominal}` : l.text);
export const answerFor = (l: Pick<QaLine, "text" | "nominal">, pass: boolean): QaAnswer => ({ pass, seen: lineSeen(l) });
// The answer to this line as it reads now, or undefined when there's none or it was for other words or another size.
export const holds = (l: Pick<QaLine, "text" | "nominal">, a: QaAnswer | undefined): QaAnswer | undefined => (a && a.seen === lineSeen(l) ? a : undefined);
// Only the answers that still hold, by line key.
export function freshAnswers(lines: QaLine[], answers: Record<string, QaAnswer | undefined>): Record<string, QaAnswer> {
  return Object.fromEntries(lines.flatMap((l) => (holds(l, answers[l.key]) ? [[l.key, answers[l.key]!]] : [])));
}
export type OffLine = { key: string; why: string; name: string };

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

// A team line that checks the same thing as one of the drawing's own dimensions: it's asked once,
// with the drawing's size beside it.
const SAME_SIZE: Record<string, string> = { "Plate thickness": "dim:thickness", Length: "dim:length" };

// The part's checklist: the team's lines its rules pick, in their order, then the part's own,
// then its drawing's. A drawing's marked sizes are checked at the last QA only, when the part is
// finished; a bought part has no drawing lines. Claude's lines wait for the last QA too: they are
// about the finished part, and one that can't pass yet would hold up a QA in the middle.
// `off`: keys Claude took off; they come back in `off`, to be put back.
export function checklist({
  ctx,
  stage,
  team,
  own,
  drawing,
  off = [],
}: {
  ctx: QaContext;
  stage: string;
  team: TemplateLine[];
  own: PartLine[];
  drawing: DrawingLine[];
  off?: OffLine[];
}): { lines: QaLine[]; off: (OffLine & { text: string })[] } {
  const sizes = new Map(stage === "final" ? drawing.map((d) => [d.id, d.text]) : []);
  const taken = new Set<string>();
  const matching = team.filter((t) => ruleMatches(t.rule, ctx));
  const lines = matching.map((t): QaLine => {
    const dim = SAME_SIZE[t.text];
    const nominal = dim && sizes.get(dim);
    if (nominal) taken.add(dim);
    return { key: `t:${t.id}`, text: t.text, ...(nominal ? { nominal, place: [dim] } : {}), from: "list" };
  });
  const all: QaLine[] = [
    // The general lines first, then the part type's.
    ...lines.filter((_, i) => !narrow(matching[i].rule)),
    ...lines.filter((_, i) => narrow(matching[i].rule)),
    ...own
      .filter((p) => !p.ai || !stage.startsWith("before"))
      .map((p): QaLine => ({ key: `p:${p.id}`, text: p.text, from: "part", ...(p.place?.length ? { place: p.place } : {}), ...(p.ai ? { ai: p.ai } : {}) })),
    ...(stage === "final" ? drawing.filter((d) => !taken.has(d.id)).map((d): QaLine => ({ key: `d:${d.id}`, text: d.name ?? d.text, nominal: d.text, from: "drawing", place: [d.id] })) : []),
  ];
  const gone = new Map(off.map((o) => [o.key, o]));
  return {
    lines: all.filter((l) => l.from === "part" || !gone.has(l.key)),
    off: all.flatMap((l) => (l.from !== "part" && gone.has(l.key) ? [{ ...gone.get(l.key)!, text: l.text }] : [])),
  };
}

// Strict (Harel, 2026-12-17): approved only when every line passed. Returns the first line that stops it, or null.
export function approveBlocker(lines: QaLine[], answers: Record<string, QaAnswer | undefined>): string | null {
  const open = lines.find((l) => !holds(l, answers[l.key])?.pass);
  if (!open) return null;
  return answers[open.key] && !holds(open, answers[open.key]) ? `"${open.text}" changed since you checked it. Check it again.` : `"${open.text}" isn't ticked as passed.`;
}

// The lines as they were checked, kept with the QA so a later edit of the list doesn't change it.
// Only the answered ones: a line nobody looked at didn't fail, and the shop read it as if it had.
export function checkedItems(lines: QaLine[], answers: Record<string, QaAnswer | undefined>): QaCheckedItem[] {
  return lines.flatMap((l) => {
    const a = holds(l, answers[l.key]);
    return a ? [{ key: l.key, text: l.text, ...(l.nominal ? { nominal: l.nominal } : {}), pass: a.pass }] : [];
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
