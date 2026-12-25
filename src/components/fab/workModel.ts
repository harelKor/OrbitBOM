import { areaOfMachine, getMachine } from "@/config/machines";
import type { Priority } from "@/config/priorities";
import type { CardPart } from "@/components/bom/types";
import { heldForQa } from "@/components/bom/heldForQa";
import { batchOrder, batchWaiting, countAt, fabCounts, fabStage, isWaiting, stockOf } from "@/lib/fab";
import type { PartChanges } from "@/lib/parts/changes";
import { isMidQa, statusMachine, statusQuantity } from "@/lib/status";
import { isPostProcessing, type Batch } from "./fabModel";

// Shop Fab's Work mode, without React (Harel, 2026-12-25): the shop's work as cards, one per batch
// or loose part, and which of them a member sees first.

// waiting: nobody started it. making: being made. made: every piece is counted, and "Move to QA?"
// waits for an answer. post: in Post Processing.
export type WorkState = "waiting" | "making" | "made" | "post";
export type Work = {
  key: string;
  machine: string;
  batch: Batch | null; // null: nobody batched it for this machine yet ("I'm on it" makes the batch)
  from: Batch | null; // the batch its parts are still in, made at the machine before this one
  parts: CardPart[]; // its parts with work left here
  members: CardPart[]; // every part of it, the finished ones too
  state: WorkState;
  owner: string | null; // a batch's maker: who it's for before it starts, who is on it after
};

// Work left on the part in the shop, and the machine it's left at. A part waiting for CAD's QA
// before its next process has none.
const machineNow = (p: CardPart) => {
  const m = fabStage(p) && !isMidQa(p) ? statusMachine(p) : null;
  return m && !areaOfMachine(m) ? m : null;
};

function stateOf(machine: string, parts: CardPart[], members: CardPart[]): WorkState {
  if (batchWaiting(machine, members).length) return "waiting";
  if (parts.some((p) => !isPostProcessing(p) && !heldForQa(p))) return "making";
  return parts.some(heldForQa) ? "made" : "post";
}

export function buildWork(batches: Batch[], parts: CardPart[]): Work[] {
  const out: Work[] = [];
  const batched = new Set<string>();
  for (const batch of batches) {
    const members = parts.filter((p) => p.groups.some((g) => g.id === batch.id));
    for (const p of members) batched.add(p.id);
    const here = members.filter((p) => batch.machine && machineNow(p) === batch.machine);
    if (batch.machine && here.length) out.push({ key: batch.id, machine: batch.machine, batch, from: null, parts: here, members, state: stateOf(batch.machine, here, members), owner: batch.madeBy });
    // Its parts that moved on to another machine: one card there, taken together as a new batch.
    const moved = new Map<string, CardPart[]>();
    for (const p of members) {
      const m = machineNow(p);
      if (!m || m === batch.machine) continue;
      const key = `${batch.id}:${m}:${stockOf(p) ?? ""}`;
      moved.set(key, [...(moved.get(key) ?? []), p]);
    }
    for (const [key, list] of moved) {
      const m = machineNow(list[0])!;
      out.push({ key, machine: m, batch: null, from: batch, parts: list, members: list, state: stateOf(m, list, list), owner: null });
    }
  }
  for (const p of parts) {
    const m = batched.has(p.id) ? null : machineNow(p);
    if (m) out.push({ key: `part:${p.id}`, machine: m, batch: null, from: null, parts: [p], members: [p], state: stateOf(m, [p], [p]), owner: null });
  }
  return out;
}

const NONE: Priority = "normal";
// Free work first, then what waits for someone else, then what others are on; batches before loose
// parts, by the shop's own order.
const rank = (w: Work) => (!w.owner ? 0 : w.state === "waiting" ? 1 : 2);
const queued = (w: Work) => ({ id: w.key, priority: (w.batch ?? w.from)?.priority ?? NONE, createdAt: (w.batch ?? w.from)?.createdAt ?? "2000-01-01", need: (w.batch ?? w.from)?.need });
const inOrder = (a: Work, b: Work) => rank(a) - rank(b) || Number(!(a.batch ?? a.from)) - Number(!(b.batch ?? b.from)) || batchOrder(queued(a), queued(b));

export type WorkPlan = {
  making: Work[]; // the member is on it
  forMe: Work[]; // given to them, not started
  sections: { machine: string; work: Work[] }[]; // the machines shown, with everyone else's work on them
  post: Work[]; // in Post Processing and not theirs
  others: { machine: string; parts: number }[]; // the other machines with work, as boxes
};

// What a member sees: their own work, then their machines (or the one they picked), then the rest.
export function planWork(work: Work[], { me, machines, picked }: { me: string; machines: readonly string[]; picked?: string }): WorkPlan {
  const sorted = [...work].sort(inOrder);
  const mine = sorted.filter((w) => w.owner === me);
  const rest = sorted.filter((w) => w.owner !== me);
  const onMachine = rest.filter((w) => w.state !== "post");
  const shown = picked ? [picked] : machines;
  const counts = new Map<string, number>();
  for (const w of onMachine) if (!shown.includes(w.machine)) counts.set(w.machine, (counts.get(w.machine) ?? 0) + w.parts.length);
  return {
    making: mine.filter((w) => w.state !== "waiting"),
    forMe: mine.filter((w) => w.state === "waiting"),
    sections: shown.map((machine) => ({ machine, work: onMachine.filter((w) => w.machine === machine) })),
    post: rest.filter((w) => w.state === "post"),
    others: [...counts].map(([machine, parts]) => ({ machine, parts })).sort((a, b) => (getMachine(a.machine)?.name ?? "").localeCompare(getMachine(b.machine)?.name ?? "")),
  };
}

// Who is on each machine now, for Plan's machine boxes.
export function onNow(work: Work[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const w of work) {
    if (!w.owner || w.state !== "making") continue;
    const names = out.get(w.machine) ?? [];
    if (!names.includes(w.owner)) out.set(w.machine, [...names, w.owner]);
  }
  return out;
}

// "All made": each part still being made, counted in full at its process. Parts that take the same
// change are saved together.
export function allMade(w: Work): { ids: string[]; changes: PartChanges }[] {
  const out = new Map<string, { ids: string[]; changes: PartChanges }>();
  for (const p of w.parts) {
    if (isPostProcessing(p) || heldForQa(p)) continue;
    const { current, made } = fabCounts(p);
    if (!current) continue;
    const changes = countAt(current.n, statusQuantity(p) - made);
    const key = JSON.stringify(changes);
    const same = out.get(key);
    if (same) same.ids.push(p.id);
    else out.set(key, { ids: [p.id], changes });
  }
  return [...out.values()];
}

// Why a member can't take it, or null.
export const cantTake = (w: Work): string | null => (w.batch || w.parts.every(stockOf) ? null : "No material yet");

// Whether anything was counted: until then a mis-tap on "I'm on it" can be put back.
export const nothingMade = (w: Work) => w.members.every((p) => fabCounts(p).made === 0 && !isPostProcessing(p)) && w.parts.length === w.members.length && !w.parts.some(isWaiting);
