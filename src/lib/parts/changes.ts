// The one place part edits are validated and turned into column updates. The card, Bulk edit,
// sync and the MCP server all go through it, so they share the same rules (plan §3, §6):
// - choosing a status stores it and resets the counters; moving a counter clears the status;
// - editing a field that comes from Onshape marks it overridden, so later syncs keep the edit;
// - giving a COTS or Undefined part a machine in the app makes it In-house (In factory when the machine is a factory's);
// - a bought part marked In Stock from the Order List waits for CAD's QA (Harel, 2026-11-20).

import type { PartChanges } from "./changesSchema";
import type { PRIORITIES } from "@/config/priorities";
import { COTS_IN_ROUTE, COTS_IN_STOCK, ORDER_STATUSES, cotsStatusOf } from "@/config/cots";
import { DONE_STATUSES, processStatusOf } from "@/config/statuses";
import { homeOf, type KeptIn } from "./keptIn";
import { withReason } from "./sentBackNote";
import { applyStatus, computeStatus, hasProgress, isCotsProcess, isDone, isMidQa, isRemake, isUnreleased, orderStatus, processesOf, stageOf, statusAtProcess, statusQuantity, type AddedProcess, type StatusInput } from "@/lib/status";

const ORDERING: string[] = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK);

export const MAX_ADDED_PROCESSES = 20;

// The changes a part edit may carry. What they may hold is checked on the server (changesSchema.ts):
// the checker is a big library, and pages need only planPartUpdate from here.
export type { PartChanges };

// A − / + tap and nothing else (a count stepped from the saved one): the page already shows it, so
// the save needn't re-render the page each tap; the page refreshes once after the burst
// (usePartSave, audit 2026-11-25 PERF-7). A tap that also moves the status isn't one.
export function isCounterOnly(changes: PartChanges): boolean {
  const keys = Object.keys(changes).filter((k) => changes[k as keyof PartChanges] !== undefined);
  return keys.length > 0 && keys.every((k) => k === "add" || k === "addAt");
}

// Fields Onshape fills in on sync; FRCBOM's overridden_fields names (ref §6) map to these.
export const ONSHAPE_FIELDS = [
  "description",
  "material",
  "quantity",
  "process1",
  // The first added process's machine (Onshape's Process 2 property).
  "process2",
] as const;

// The part columns a plan reads.
export type PartRow = {
  displayName: string | null;
  partNumber: string | null;
  classification: "inhouse" | "cots" | "external" | "undefined";
  description: string | null;
  material: string | null;
  quantity: number;
  process1: string | null;
  addedProcesses: AddedProcess[];
  designState: string | null;
  doneProcess1: number;
  postDone: number;
  qaHeld: boolean;
  cotsQa: boolean;
  priority: (typeof PRIORITIES)[number];
  deadline: string | null;
  designerName: string | null;
  fabricators: Record<string, string>;
  note: string | null;
  notePhoto?: string | null;
  estMinutes: number | null;
  actualMinutes: number | null;
  drawingUrl: string | null;
  inventoryItemId: string | null;
  cotsLinks: { url: string; site?: string; priceUsd?: number }[];
  unitPrice: number | null;
  cotsCategory: string | null;
  stockCount: number;
  cotsSentBack: string | null;
  cotsDeliveryDate: string | null;
  orderName: string | null;
  orderMerge: string | null;
  orderQty: number | null;
  takenQty?: number;
  assemblySentAt: Date | null;
  inRobot: number;
  spareQty: number;
  keptIn?: KeptIn | null;
  overriddenFields: string[];
};

// A saved part as a plan reads it: with its fab lock's quantity when it has one, which its counts
// are measured against (statusQuantity in lib/status.ts). Never part of a plan's `set`.
// Recorded with the edit that set them (undo needs them), never shown as a change.
export const LOCK_FIELDS = ["releasedVersionId", "releasedRowId", "releasedSnapshot"];
export const UNSHOWN_FIELDS = ["overriddenFields", ...LOCK_FIELDS];

export type Saved = PartRow & Pick<StatusInput, "releasedQuantity" | "releasedSnapshot" | "fabLock">;

export type HistoryEntry = { field: string; oldValue: unknown; newValue: unknown };
export type Plan = { set: Partial<PartRow>; history: HistoryEntry[] };

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// The fields of `next` that differ from the saved part, and their history.
export function diffPlan(saved: Partial<PartRow>, next: Partial<PartRow>): Plan {
  const set: Partial<PartRow> = {};
  const history: HistoryEntry[] = [];
  for (const [field, value] of Object.entries(next) as [keyof PartRow, unknown][]) {
    if (same(saved[field], value)) continue;
    (set as Record<string, unknown>)[field] = value;
    history.push({ field, oldValue: saved[field] ?? null, newValue: value ?? null });
  }
  return { set, history };
}

// Turns `add` / `addAt` into counts from the part as it is saved now, between 0 and the quantity
// it is counted against (its released one while it has a fab lock; a stock count has no top). Counts the same change also sets keep their value.
export function resolveCounterAdds(part: Saved, changes: PartChanges): PartChanges {
  const { add, addAt, ...rest } = changes;
  if (!add && !addAt) return changes;
  const out: PartChanges = { ...rest };
  const full = statusQuantity(part);
  for (const [field, d] of Object.entries(add ?? {}) as [keyof NonNullable<PartChanges["add"]>, number][]) {
    if (out[field] !== undefined || !d) continue;
    const next = Math.max((part[field] ?? 0) + d, 0);
    // A COTS card's stock count may go past the quantity (extras on hand); done counts can't.
    out[field] = field === "stockCount" ? next : Math.min(next, full);
  }
  if (addAt?.delta && out.addedDone === undefined) {
    const i = addAt.process - 2;
    if (part.addedProcesses[i]) out.addedDone = part.addedProcesses.map((p, j) => (j === i ? Math.min(Math.max(p.done + addAt.delta, 0), full) : p.done));
  }
  return out;
}

// A part whose status was picked at a later process (Released P3, or the old Ready for Process 2
// with its counts at 0): counting there starts from that process, not over at Process 1.
function withPickedCounts(part: Saved): Saved {
  if (part.classification === "cots" || hasProgress(part) || !part.designState || stageOf(part).index === 0) return part;
  const counts = applyStatus(processStatusOf(part.designState) ? part.designState : "Released P2", part);
  return { ...part, ...counts };
}

export function planPartUpdate(
  saved: Saved,
  input: PartChanges,
  via: "ui" | "sync" | "mcp",
): Plan {
  const counting = input.add?.doneProcess1 !== undefined || input.addAt !== undefined || input.doneProcess1 !== undefined || input.addedDone !== undefined;
  // What the counts start from; history and the set compare with the saved row.
  const base = counting ? withPickedCounts(saved) : saved;
  const changes = resolveCounterAdds(base, input);
  const { status: asked, arrivedQty, doneProcess1, addedDone, addedProcesses, appendProcess, process2, fabricators, qa, qaHeld, sendToAssembly, inRobot, allInRobot, reason, ...rest } = changes;
  // Only some of the order came: the rest stays on its way (applyEachPartChanges shelves what came).
  const some = asked === COTS_IN_STOCK && arrivedQty !== undefined && base.orderQty != null && arrivedQty < base.orderQty;
  const status = some ? COTS_IN_ROUTE : asked;
  if (some) rest.orderQty = base.orderQty! - arrivedQty!;
  delete rest.arrivedOf;
  delete rest.fromShelfPrompt; // a flag for applyEachPartChanges, not a part field
  delete rest.fromStock;
  delete rest.atProcess;
  delete rest.keepLock;
  delete rest.ifUnreleased;
  const next: Partial<PartRow> = { ...rest };
  if (reason && asked) next.note = withReason(saved.note, asked, reason);
  // The photo is the note's: cleared with it.
  else if (rest.note === null && saved.notePhoto) next.notePhoto = null;
  if (base !== saved) Object.assign(next, { doneProcess1: base.doneProcess1, addedProcesses: base.addedProcesses, designState: base.designState });
  const part = { ...base, ...next } as Saved;
  const needed = statusQuantity(part);
  const after = () => ({ ...part, ...next }) as Saved;

  // The list of added processes: an entry keeps its count and QA while its machine stays.
  if (addedProcesses) {
    next.addedProcesses = addedProcesses.map((p, i) => {
      const was = part.addedProcesses[p.from ?? i];
      return was && was.machine === p.machine ? { ...was, qa: p.qa } : { machine: p.machine, qa: p.qa, done: 0, qaDone: false };
    });
  }

  if (appendProcess && !addedProcesses && part.addedProcesses.length < MAX_ADDED_PROCESSES) next.addedProcesses = [...part.addedProcesses, { ...appendProcess, done: 0, qaDone: false }];
  if (process2 !== undefined && !addedProcesses) {
    const list = part.addedProcesses;
    if (process2 === null) next.addedProcesses = list.slice(1);
    else if (!list.length) next.addedProcesses = [{ machine: process2, done: 0, qa: false, qaDone: false }];
    else if (list[0].machine !== process2) next.addedProcesses = [{ ...list[0], machine: process2, done: 0 }, ...list.slice(1)];
  }

  if (status !== undefined && !(input.ifUnreleased && !isUnreleased(saved))) {
    const picked = input.atProcess ? statusAtProcess(after(), status) : status;
    const numbered = processStatusOf(picked);
    // A numbered status the part has no process for (Released P3 with one added process) is skipped.
    if (!numbered || numbered.n - 1 <= after().addedProcesses.length) {
      const now = after();
      // Arrived from the Order List: QA first. Taken from the shelf: no QA (Harel, 2026-11-20).
      const arrived = picked === COTS_IN_STOCK && !input.fromShelfPrompt && !input.fromStock && ORDERING.includes(orderStatus(now));
      // Counted In Stock on the order pages from the shelf (the card's count, the "In Stock?" tag).
      const fromShelf = picked === COTS_IN_STOCK && !!(input.fromShelfPrompt || input.fromStock);
      const boughtP1 = now.classification !== "cots" && now.classification !== "external" && isCotsProcess(now);
      if (boughtP1 && (arrived || (fromShelf && now.addedProcesses.length))) {
        // Bought as its Process 1: In Stock on the Order List, Ready for QA in the BOM. Taken from
        // the shelf it needs no QA, so it goes straight on to its next process; either way its
        // machining is still to do (audit 2026-11-25, BOM-8).
        Object.assign(next, { designState: null, doneProcess1: needed, addedProcesses: now.addedProcesses.map((p, i) => ({ ...p, done: 0, qaDone: fromShelf && i === 0 })), qaHeld: false, cotsQa: false });
      } else {
        Object.assign(next, applyStatus(picked, now), { cotsQa: arrived && now.classification === "cots" });
      }
      // The post-processed count belongs to Post Processing and the done statuses after it.
      if (rest.postDone === undefined && picked !== "Post Processing" && !(DONE_STATUSES as string[]).includes(picked)) next.postDone = 0;
    }
  }
  if (doneProcess1 !== undefined || addedDone !== undefined) {
    const now = after();
    if (doneProcess1 !== undefined) next.doneProcess1 = doneProcess1;
    // Nothing is counted at a process still waiting for CAD's QA (audit 2026-11-25, BOM-1). A part
    // set to a done status from a menu (no counts yet) still takes its "−" as before.
    const procs = processesOf(now);
    const shut = (i: number, n: number) => via !== "sync" && hasProgress(base) && procs[i + 1]?.qa && !procs[i + 1].qaDone && n > now.addedProcesses[i].done;
    if (addedDone !== undefined) next.addedProcesses = now.addedProcesses.map((p, i) => (addedDone[i] === undefined || shut(i, addedDone[i]) ? p : { ...p, done: addedDone[i] }));
    // Moving a counter clears the stored design state, as FRCBOM does. Not one picked in the same
    // change that stands beside counted pieces (isRemake): undoing a remake's move to QA.
    const counts = [next.doneProcess1 ?? now.doneProcess1, ...(next.addedProcesses ?? now.addedProcesses).map((p) => p.done)];
    if (counts.some((n) => n > 0) && !(status !== undefined && isRemake(after()))) next.designState = null;
  }
  if (qaHeld !== undefined) next.qaHeld = qaHeld;
  if (qa === "approve") {
    const now = after();
    if (now.classification === "cots") {
      if (now.cotsQa) next.cotsQa = false;
    } else if (isMidQa(now)) {
      const i = stageOf(now).index - 1;
      next.addedProcesses = now.addedProcesses.map((p, j) => (j === i ? { ...p, qaDone: true } : p));
      next.qaHeld = false;
    } else if (computeStatus(now) === "Ready for QA") Object.assign(next, applyStatus(COTS_IN_STOCK, now));
  } else if (qa === "reopen") {
    const now = after();
    const stage = stageOf(now);
    const released = now.addedProcesses[stage.index - 1];
    if (now.classification === "cots") {
      if (computeStatus(now) === COTS_IN_STOCK) next.cotsQa = true;
    } else if (stage.status === "Released P2+" && hasProgress(now) && released?.qaDone && (released.qa || (stage.index === 1 && isCotsProcess(now)))) {
      next.addedProcesses = now.addedProcesses.map((p, j) => (j === stage.index - 1 ? { ...p, qaDone: false } : p));
      next.designState = null;
    } else if (computeStatus(now) === COTS_IN_STOCK) {
      // Back to the final Ready for QA, every process made and its QAs passed, as the approval found it.
      // applyStatus("Ready for QA") reads an In Stock part as being at Process 1, so a part with added
      // processes would go back to its second machine.
      const all = statusQuantity(now);
      if (now.addedProcesses.length) Object.assign(next, { designState: null, doneProcess1: all, addedProcesses: now.addedProcesses.map((p) => ({ ...p, done: all, qaDone: true })), qaHeld: false });
      else Object.assign(next, applyStatus("Ready for QA", now));
    }
  }
  if (fabricators) next.fabricators = { ...part.fabricators, ...fabricators };
  // Units taken so far count toward the item the card had. In Stock keeps them: a count of the drawer then
  // knows which of its units left it (Harel, 2026-12-31). Going back to be bought again starts over.
  if ((after().takenQty ?? 0) > 0) {
    const now = after();
    const again = cotsStatusOf(saved.designState) === COTS_IN_STOCK && cotsStatusOf(now.designState) !== COTS_IN_STOCK && rest.takenQty === undefined;
    const over = now.classification !== "cots" || now.inventoryItemId !== saved.inventoryItemId || again;
    if (over) next.takenQty = 0;
    else if (now.takenQty! > now.quantity) next.takenQty = now.quantity;
  }
  // A status picked from a menu takes the part out of the robot (In Stock: taken out; Reproduction:
  // remade); one that isn't done takes it off the Assembly page too (Harel, 2026-12-13).
  // Not when CAD asked for more of it: the ones already in are still in while the rest are made or bought
  // (Harel, 2026-12-29), so a part that wasn't done keeps its count through the statuses after that too.
  const wasDone = isDone(part) && via !== "sync";
  if (status !== undefined && "designState" in next && part.inRobot > 0 && (wasDone || status === "Reproduction")) next.inRobot = 0;
  {
    const now = after();
    const done = isDone(now);
    if (done && sendToAssembly !== undefined) next.assemblySentAt = sendToAssembly ? (part.assemblySentAt ?? new Date()) : null;
    if (done && (inRobot !== undefined || allInRobot)) {
      next.inRobot = allInRobot ? Math.max(now.quantity, 1) : Math.min(inRobot!, Math.max(now.quantity, 1));
      // Counted into the robot: it was at assembly.
      if (next.inRobot > 0 && !now.assemblySentAt && !next.assemblySentAt) next.assemblySentAt = new Date();
    }
    // Taken off the Assembly page: none of it is counted in the robot any more.
    if (sendToAssembly === false && done) next.inRobot = 0;
    if (!done && wasDone && (now.inRobot > 0 || now.assemblySentAt)) Object.assign(next, { inRobot: 0, assemblySentAt: null });
    // CAD asks for fewer than were in: never counted past the quantity.
    const most = Math.max(now.quantity, 1);
    if ((next.inRobot ?? now.inRobot) > most) next.inRobot = most;
  }
  // Back on a machine, or in the robot: where it was kept isn't where it is.
  if (part.keptIn && !homeOf(after())) next.keptIn = null;
  const setsMachine = !!rest.process1 || !!process2 || !!addedProcesses?.length || !!appendProcess;
  if (via !== "sync" && setsMachine && rest.classification === undefined && (saved.classification === "cots" || saved.classification === "undefined")) next.classification = "inhouse";

  const { set, history } = diffPlan(saved, next);

  if (via !== "sync") {
    const firstMachine = (l: AddedProcess[] | undefined) => l?.[0]?.machine ?? null;
    const changed = (f: (typeof ONSHAPE_FIELDS)[number]) => (f === "process2" ? "addedProcesses" in set && firstMachine(set.addedProcesses) !== firstMachine(saved.addedProcesses) : f in set);
    const overridden = ONSHAPE_FIELDS.filter((f) => changed(f) && !saved.overriddenFields.includes(f));
    if (overridden.length) {
      // Recorded like any field, so undoing the edit hands the field back to Onshape's sync.
      set.overriddenFields = [...saved.overriddenFields, ...overridden];
      history.push({ field: "overriddenFields", oldValue: saved.overriddenFields, newValue: set.overriddenFields });
    }
  }
  return { set, history };
}
