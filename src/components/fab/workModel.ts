import { areaOfMachine, MACHINES } from "@/config/machines";
import type { Priority } from "@/config/priorities";
import { partTitle, type CardPart } from "@/components/bom/types";
import { processStatusName, processStatusOf } from "@/config/statuses";
import { heldForQa } from "@/components/bom/heldForQa";
import { FINISHED_STATUS, batchCut, batchOrder, batchWaiting, countAt, fabCounts, fabStage, isSentBackStatus, isWaiting, stockOf, type BatchNeed } from "@/lib/fab";
import { makingStock } from "@/lib/fab/gather";
import { askedOf, stockQuestion, type Asked } from "@/lib/fab/stockPlan";
import type { PartChanges } from "@/lib/parts/changes";
import { newestReason } from "@/lib/parts/sentBackNote";
import { computeStatus, isMidQa, stageOf, statusMachine, statusQuantity } from "@/lib/status";
import { POST_PROCESSING, atProcess, isPostProcessing, materialKeyOf, type Batch } from "./fabModel";

// Shop Fab's Work mode, without React (Harel, 2026-12-25): the shop's work as cards, one per batch
// or loose part, and which of them a member sees first.

// waiting: nobody started it. making: being made. made: every piece is counted, and "Move to QA?"
// waits for an answer. post: in Post Processing (the Post Processing box shows those). sent: moved to
// Post Processing or QA on this visit, kept in place so it can be undone (Harel, 2026-12-27). done: finished.
export type WorkState = "waiting" | "making" | "made" | "post" | "sent" | "done";
// The parts moved on on this visit and the machine they were at.
export type Sent = ReadonlyMap<string, string>;
export const isMovedOn = (p: CardPart) => computeStatus(p) === FINISHED_STATUS || isPostProcessing(p);
export type Work = {
  key: string;
  machine: string;
  batch: Batch | null; // null: nobody batched it for this machine yet ("I'm on it" makes the batch)
  from: Batch | null; // the batch its parts are still in, made at the machine before this one
  parts: CardPart[]; // its parts with work left here
  members: CardPart[]; // every part of it, the finished ones too
  state: WorkState;
  owner: string | null; // a batch's maker: who it's for before it starts, who is on it after
  need?: BatchNeed; // a loose part's: the assembly steps that wait for it (a batch has its own)
};

// Work left on the part in the shop, and the machine it's left at. A part waiting for CAD's QA
// before its next process has none.
export const machineNow = (p: CardPart) => {
  const m = fabStage(p) && !isMidQa(p) ? statusMachine(p) : null;
  return m && !areaOfMachine(m) ? m : null;
};

function stateOf(machine: string, parts: CardPart[], members: CardPart[]): WorkState {
  if (batchWaiting(machine, members).length) return "waiting";
  if (parts.some((p) => !isPostProcessing(p) && !heldForQa(p))) return "making";
  return parts.some(heldForQa) ? "made" : "post";
}

export function buildWork(batches: Batch[], parts: CardPart[], sent: Sent = new Map(), needs: Readonly<Record<string, BatchNeed>> = {}): Work[] {
  const wasSent = (p: CardPart) => sent.has(p.id) && isMovedOn(p);
  const at = (p: CardPart) => (wasSent(p) ? sent.get(p.id)! : machineNow(p));
  // What is left to do on a card, or, once nothing is, the parts just sent on.
  const left = (machine: string, here: CardPart[], members: CardPart[]): Pick<Work, "parts" | "state"> => {
    const open = here.filter((p) => !wasSent(p));
    const state = open.length ? stateOf(machine, open, members) : "sent";
    return (state === "post" && open.length < here.length) || state === "sent" ? { parts: here.filter(wasSent), state: "sent" } : { parts: open, state };
  };
  const out: Work[] = [];
  const batched = new Set<string>();
  for (const batch of batches) {
    const members = parts.filter((p) => p.groups.some((g) => g.id === batch.id));
    for (const p of members) batched.add(p.id);
    const here = members.filter((p) => batch.machine && at(p) === batch.machine);
    if (batch.machine && here.length) out.push({ key: batch.id, machine: batch.machine, batch, from: null, members, ...left(batch.machine, here, members), owner: batch.madeBy });
    // Its parts that moved on to another machine: one card there, taken together as a new batch.
    const moved = new Map<string, CardPart[]>();
    for (const p of members) {
      const m = at(p);
      if (!m || m === batch.machine) continue;
      const key = `${batch.id}:${m}:${stockOf(p) ?? ""}`;
      moved.set(key, [...(moved.get(key) ?? []), p]);
    }
    for (const [key, list] of moved) {
      const m = at(list[0])!;
      out.push({ key, machine: m, batch: null, from: batch, members: list, ...left(m, list, list), owner: null });
    }
  }
  for (const p of parts) {
    const m = batched.has(p.id) ? null : at(p);
    if (m) out.push({ key: `part:${p.id}`, machine: m, batch: null, from: null, members: [p], ...left(m, [p], [p]), owner: null, ...(needs[p.id] && { need: needs[p.id] }) });
  }
  return out;
}

const NONE: Priority = "normal";
// Free work first, then what waits for someone else, then what others are on; batches before loose
// parts, by the shop's own order.
const rank = (w: Work) => (!w.owner ? 0 : w.state === "waiting" ? 1 : 2);
const queued = (w: Work) => ({ id: w.key, priority: (w.batch ?? w.from)?.priority ?? NONE, createdAt: (w.batch ?? w.from)?.createdAt ?? "2000-01-01", need: (w.batch ?? w.from)?.need });
// Loose parts: what QA sent back first, then what assembly waits for, then the same sheet side by side.
const NO_NEED = { priority: NONE, createdAt: "2000-01-01", id: "" };
const looseOrder = (a: Work, b: Work) =>
  Number(!isSentBackStatus(a.parts[0])) - Number(!isSentBackStatus(b.parts[0])) ||
  batchOrder({ ...NO_NEED, need: a.need }, { ...NO_NEED, need: b.need }) ||
  (stockOf(a.parts[0]) ?? "").localeCompare(stockOf(b.parts[0]) ?? "", undefined, { numeric: true }) ||
  partTitle(a.parts[0]).localeCompare(partTitle(b.parts[0]), undefined, { numeric: true }) ||
  a.key.localeCompare(b.key);
const isLoose = (w: Work) => !w.batch && !w.from;
const inOrder = (a: Work, b: Work) => rank(a) - rank(b) || Number(isLoose(a)) - Number(isLoose(b)) || (isLoose(a) ? looseOrder(a, b) : batchOrder(queued(a), queued(b)));

export type WorkPlan = {
  making: Work[]; // the member is on it
  forMe: Work[]; // given to them, not started
  sections: { machine: string; work: Work[] }[]; // the machines shown, with everyone else's work on them
};

// The parts left on these cards: a section's number, counted as its machine's box is.
export const partsLeft = (work: Work[]) => work.reduce((n, w) => n + (w.state === "post" || w.state === "sent" ? 0 : w.parts.length), 0);

// The pieces made at the machine, of all the card's parts: the ones past it are made in full.
export function piecesMade(w: Work): { made: number; of: number } {
  let made = 0;
  let of = 0;
  for (const p of w.members) {
    const full = statusQuantity(p);
    of += full;
    made += w.parts.includes(p) ? Math.min(fabCounts(p).made, full) : full;
  }
  return { made, of };
}

// The part QA sent back and why, in one line, for its batch's closed card. Null when none was.
export function sentBackLine(members: CardPart[]): string | null {
  const back = members.filter((p) => p.qaFail || isSentBackStatus(p));
  if (!back.length) return null;
  const [p] = back;
  // Sent back from the status menu, the reason is the newest such line of the note: "Reproduction: too small".
  const why = p.qaFail?.note || p.qaFail?.failed[0]?.text || newestReason(p.note);
  return `${partTitle(p)}${back.length > 1 ? ` +${back.length - 1}` : ""}${why ? `: ${why.split("\n")[0]}` : ""}`;
}

// The parts to make at each machine, in the shop's order, for the boxes on top.
export function machineCounts(work: Work[]): { machine: string; parts: number }[] {
  const n = (m: string) => work.reduce((sum, w) => sum + (w.machine === m && w.state !== "post" && w.state !== "sent" ? w.parts.length : 0), 0);
  return MACHINES.map((m) => ({ machine: m.id, parts: n(m.id) })).filter((m) => m.parts > 0);
}

// What a member sees: their own work, then the machines of the box picked.
export function planWork(work: Work[], { me, shown }: { me: string; shown: readonly string[] }): WorkPlan {
  const sorted = work.filter((w) => w.state !== "post").sort(inOrder);
  const mine = sorted.filter((w) => w.owner === me);
  const rest = sorted.filter((w) => w.owner !== me);
  return {
    making: mine.filter((w) => w.state !== "waiting"),
    forMe: mine.filter((w) => w.state === "waiting"),
    sections: shown.map((machine) => ({ machine, work: rest.filter((w) => w.machine === machine) })),
  };
}

// The materials of the cards shown, with how many parts each has left to make, for the filter boxes
// (Harel, 2026-12-29). `active`: the one picked stays while its last cards are only waiting for an Undo.
export function materialCounts(plan: WorkPlan, active: string | null = null): Map<string, number> {
  const out = new Map<string, number>();
  for (const w of [...plan.making, ...plan.forMe, ...plan.sections.flatMap((s) => s.work)])
    for (const p of w.parts) {
      const key = materialKeyOf(p);
      if (w.state !== "sent") out.set(key, (out.get(key) ?? 0) + 1);
      else if (key === active && !out.has(key)) out.set(key, 0);
    }
  return out;
}

// Only the cards with a part of that material.
export const ofMaterial = (work: Work[], material: string | null) => (material ? work.filter((w) => w.parts.some((p) => materialKeyOf(p) === material)) : work);

// A member's own batches that are made: nothing of them is left at their machine. Newest first.
export function finishedWork(batches: Batch[], parts: CardPart[], work: Work[], me: string): Work[] {
  const open = new Set(work.map((w) => w.key));
  const madeAt = (w: Work) => Math.max(...w.members.map((p) => (p.fabFinishedAt ? new Date(p.fabFinishedAt).getTime() : 0)), Date.parse(w.batch!.createdAt));
  return batches
    .filter((b) => b.madeBy === me && b.machine && !open.has(b.id))
    .map((batch): Work => {
      const members = parts.filter((p) => p.groups.some((g) => g.id === batch.id));
      return { key: batch.id, machine: batch.machine!, batch, from: null, parts: members, members, state: "done", owner: me };
    })
    .filter((w) => batchCut(w.machine, w.members) === "cut")
    .sort((a, b) => madeAt(b) - madeAt(a));
}

// What takes a part back out of Ready for QA or Post Processing to where it was: held at its machine,
// or its status, and the pieces counted then.
export function undoQa(before: CardPart): PartChanges {
  if (heldForQa(before)) return { qaHeld: true, doneProcess1: before.doneProcess1, ...(before.addedProcesses.length && { addedDone: before.addedProcesses.map((p) => p.done) }) };
  const status = computeStatus(before);
  const later = processStatusOf(status);
  return {
    status: later ? processStatusName(later.group, stageOf(before).index + 1) : status,
    doneProcess1: before.doneProcess1,
    ...(before.postDone > 0 && { postDone: before.postDone }),
    ...(before.addedProcesses.length && { addedDone: before.addedProcesses.map((p) => p.done) }),
  };
}

// "All made": each part still being made, counted in full at its process. Parts that take the same
// change are saved together.
export function allMade(w: Work): { ids: string[]; changes: PartChanges }[] {
  return sameChanges(
    w.parts.flatMap((p) => {
      const { current, made } = fabCounts(p);
      return isPostProcessing(p) || heldForQa(p) || !current ? [] : [{ id: p.id, changes: countAt(current.n, statusQuantity(p) - made) }];
    }),
  );
}

// "+1 made", the big button of a card being made: the card's own "+" (fabCounts' addOne) on a part
// made on its own ("I'm on it" gives it a batch of one). Never on a batch of several, even with one part
// left to count (Harel, 2027-01-02): each part's own "+" is in the open batch.
export function oneMore(w: Work): { part: CardPart; changes: PartChanges } | null {
  if (w.members.length > 1) return null;
  const counting = w.parts.flatMap((p) => {
    const { addOne } = fabCounts(p);
    return isPostProcessing(p) || heldForQa(p) || !addOne ? [] : [{ part: p, changes: addOne }];
  });
  return counting.length === 1 ? counting[0] : null;
}

// Cut on the laser with a pocket in it: the pocket is still to be milled, so it isn't ready for QA.
export const hasPocketLeft = (p: CardPart) => statusMachine(p) === "laser" && !!p.geometry?.cut?.clearedCm3;

export const TO_QA: PartChanges = { qaHeld: false };
export const TO_POST: PartChanges = atProcess(POST_PROCESSING);

// The Done window (after "All made" or the last "+1 made"): where each made part goes, and whether it is
// put in its place there (its system's QA Drawer, the P-P Box) in the same save. "skip": not yet, it stays
// held at its machine and the card offers it again.
export type DoneWhere = "qa" | "pp" | "skip";
export function doneSaves(parts: readonly CardPart[], whereOf: (p: CardPart) => DoneWhere, put: { qa: boolean; pp: boolean }): { ids: string[]; changes: PartChanges }[] {
  return sameChanges(
    parts.flatMap((p) => {
      const where = whereOf(p);
      if (where === "skip") return [];
      const changes = where === "qa" ? { ...TO_QA, ...(put.qa && { keptIn: "qa" as const }) } : { ...TO_POST, ...(put.pp && { keptIn: "pp" as const }) };
      return [{ id: p.id, changes }];
    }),
  );
}

// Whether counting these members raises the batch's "Keep the offcut?": every batch on its sheet is then
// cut. `sheets`: the page's batches as saved, this one among them.
type Sheet = Asked & { machine: string | null };
export function offcutAfter(id: string, sheets: readonly Sheet[], members: readonly CardPart[]): boolean {
  const all = sheets.map((b) => (b.id === id ? askedOf(b, members) : b));
  const b = all.find((x) => x.id === id);
  return !!b && stockQuestion(b, all) === "keep";
}

// Several parts' changes, saved together where they're the same.
export function sameChanges(list: { id: string; changes: PartChanges }[]): { ids: string[]; changes: PartChanges }[] {
  const out = new Map<string, { ids: string[]; changes: PartChanges }>();
  for (const { id, changes } of list) {
    const key = JSON.stringify(changes);
    const same = out.get(key);
    if (same) same.ids.push(id);
    else out.set(key, { ids: [id], changes });
  }
  return [...out.values()];
}

// Why a member can't take it, or null.
export const cantTake = (w: Work): string | null => (w.batch || w.parts.every(stockOf) ? null : "No material yet");

// The other parts "I'm on it" can take along (Harel, 2026-12-30): waiting at the same machine, of the same
// material, with nobody on them and in no batch of that machine. `from`: the batch of the machine
// before that one is still in.
export type AlsoHere = { part: CardPart; from: string | null };
export function alsoHere(w: Work, all: readonly Work[]): AlsoHere[] {
  const stock = w.batch ? null : stockOf(w.parts[0]);
  if (!stock) return [];
  return all
    .filter((o) => o.key !== w.key && !o.batch && !o.owner && o.machine === w.machine && o.state === "waiting" && stockOf(o.parts[0]) === stock)
    .flatMap((o) => o.parts.map((part) => ({ part, from: o.from?.id ?? null })))
    .sort((a, b) => partTitle(a.part).localeCompare(partTitle(b.part), undefined, { numeric: true }));
}

// The member's batches the server puts together (lib/fab/gather.ts), as far as the page can tell, by
// machine and material.
export function mineByStock(work: readonly Work[], me: string): Map<string, Work[]> {
  const out = new Map<string, Work[]>();
  for (const w of work) {
    if (!w.batch || w.owner !== me || w.batch.gcode || w.batch.onshapeLayoutUrl) continue;
    const stock = makingStock(w.machine, w.members);
    if (stock) out.set(`${w.machine}\n${stock}`, [...(out.get(`${w.machine}\n${stock}`) ?? []), w]);
  }
  return out;
}

// Whether anything was counted: until then a mis-tap on "I'm on it" can be put back.
export const nothingMade = (w: Work) => w.members.every((p) => fabCounts(p).made === 0 && !isPostProcessing(p)) && w.parts.length === w.members.length && !w.parts.some(isWaiting);
