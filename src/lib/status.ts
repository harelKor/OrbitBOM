// computeStatus: the one status function shared by the UI, stats views and MCP (plan §3).
// Mirrors FRCBOM's status.js (ref §4):
// - a new part is Not Started;
// - while every done counter is 0, the status is the stored design_state;
// - once any counter is above 0, the status is derived from the first unfinished process;
// - COTS parts use their own statuses (config/cots.ts) and ignore the counters;
// - a part at a Factory Fab factory reads as one of FACTORY_STATUSES, at a team printer as
//   PRINT_STATUSES: the machine of the process it is at now decides (Harel, 2026-11-20).
//
// Processes (Harel, 2026-11-20): Process 1, then any number of added processes, each with its own
// machine, done counter and "QA needed" tick (QA before that process starts). Finishing process N
// releases the part to N+1 (Released P{N+1}), or sends it to Ready for QA first when N+1 needs QA;
// a CAD member's approval then releases it. After the last process: Ready for QA → In Stock.
// Process 1 may be COTS: bought on the Order List, then always QA before the next process.

import {
  DEFAULT_STATUS,
  DONE_STATUSES,
  IN_PROCESS_LATER,
  LEGACY_STATUSES,
  READY_FOR_QA,
  RELEASED_LATER,
  getStatus,
  isPickableStatus,
  isStatusName,
  processStatusName,
  processStatusOf,
  statusLabel,
  statusText,
  toFactoryStatus,
  toPrintStatus,
  type StatusName,
} from "@/config/statuses";
import { COTS_PROCESS, areaOfMachine, getMachine, isFactoryFabMachine, isPrinter, type FabArea } from "@/config/machines";
import { COTS_IN_STOCK, ORDER_STATUSES, cotsStatusOf, isCotsStatusName, type CotsStatusName } from "@/config/cots";

// A made part's status or a COTS part's.
export type PartStatus = StatusName | CotsStatusName;

// A process added after Process 1 (parts.added_processes). `qa`: QA is needed before it starts;
// `qaDone`: that QA was approved.
export type AddedProcess = { machine: string; done: number; qa: boolean; qaDone?: boolean };

export type StatusInput = {
  classification: "inhouse" | "cots" | "external" | "undefined";
  quantity: number;
  designState: string | null;
  process1: string | null;
  doneProcess1: number;
  addedProcesses: AddedProcess[];
  // The last "+" finished a step that leads to QA and the member answered "No" to "Move to QA?":
  // the part stays at its process until the card's Move to QA (Harel, 2026-11-20).
  qaHeld: boolean;
  // A bought part arrived from the Order List and waits for CAD's QA (Harel, 2026-11-20).
  cotsQa: boolean;
  // How many copies are in the robot (lib/assembly/inRobot.ts); all of them shows as In Robot.
  inRobot?: number | null;
  // A spare copy's original part: spares don't count toward the robot's completion.
  spareOf?: string | null;
  // The quantity it was released to fab at, in whichever shape the caller has it: the column
  // (`releasedQuantity` in lib/parts/released.ts), the part row's snapshot or a card's fab lock.
  releasedQuantity?: number | null;
  releasedSnapshot?: { quantity: number; madeBefore?: number } | null;
  fabLock?: { quantity: number } | null;
};

// How many copies a made part's counters must reach. While it has a fab lock (it was released),
// the quantity it was released at, the same as its To Fab card; it moves to the live CAD quantity
// only when the part is released again (or its fab version is updated). So CAD raising the
// quantity after release doesn't send a finished part back to In Process, and lowering it doesn't
// finish one early (Harel, 2026-12-16). COTS parts have no lock.
export type Lockable = Pick<StatusInput, "classification" | "quantity" | "releasedQuantity" | "releasedSnapshot" | "fabLock">;
export function releasedQuantityOf(part: Lockable): number | null {
  return part.classification === "cots" ? null : (part.releasedQuantity ?? part.releasedSnapshot?.quantity ?? part.fabLock?.quantity ?? null);
}
export const statusQuantity = (part: Lockable): number => Math.max(releasedQuantityOf(part) ?? part.quantity, 1);

// One process of a part, Process 1 first.
export type Proc = { machine: string | null; done: number; qa: boolean; qaDone: boolean };

export const isCotsProcess = (part: Pick<StatusInput, "process1">) => part.process1 === COTS_PROCESS;

export function processesOf(part: Pick<StatusInput, "process1" | "doneProcess1" | "addedProcesses">): Proc[] {
  return [
    { machine: part.process1, done: part.doneProcess1, qa: false, qaDone: true },
    // A bought Process 1 is always checked before the next process.
    ...(part.addedProcesses ?? []).map((p, i) => ({ machine: p.machine, done: p.done, qa: p.qa || (i === 0 && isCotsProcess(part)), qaDone: !!p.qaDone })),
  ];
}

function storedStatus(designState: string | null): StatusName {
  if (designState && isStatusName(designState)) return designState;
  const later = processStatusOf(designState);
  if (later) return later.group;
  if (designState && designState in LEGACY_STATUSES) return LEGACY_STATUSES[designState];
  return DEFAULT_STATUS;
}

export function hasProgress(part: Pick<StatusInput, "process1" | "doneProcess1" | "addedProcesses">): boolean {
  return processesOf(part).some((p) => p.done > 0);
}

// Where a made part is: its status (before the factory / printer lists), the process it is at
// (0 = Process 1; past the last one once all are done) and whether a Ready for QA is mid-way
// (before an added process) rather than the final one.
export type Stage = { status: StatusName | CotsStatusName; index: number; midQa: boolean; buying: boolean };

const ORDERING: string[] = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK);

export function stageOf(part: StatusInput): Stage {
  const procs = processesOf(part);
  const needed = statusQuantity(part);
  const last = procs.length - 1;
  if (!hasProgress(part)) {
    // A bought Process 1 still on the COTS page shows its order status.
    if (isCotsProcess(part) && part.designState && ORDERING.includes(part.designState)) return { status: part.designState as CotsStatusName, index: 0, midQa: false, buying: true };
    const later = processStatusOf(part.designState);
    return { status: storedStatus(part.designState), index: later ? Math.min(later.n - 1, last) : 0, midQa: false, buying: false };
  }
  const c = procs.findIndex((p) => p.machine && p.done < needed);
  const inProcess = (i: number): Stage => ({ status: i === 0 ? "In Process 1" : IN_PROCESS_LATER, index: i, midQa: false, buying: false });
  if (c === -1) return part.qaHeld ? inProcess(last) : { status: READY_FOR_QA, index: last, midQa: false, buying: false };
  const p = procs[c];
  const picked = part.designState ? storedStatus(part.designState) : null;
  // Some pieces failed QA and are made again: the good ones stay counted under the picked status.
  if (picked && isRemake(part)) return { status: picked, index: c, midQa: false, buying: false };
  if (p.done > 0 || c === 0) return inProcess(c);
  // A status picked at this process ("In Process 3", a factory's In Factory) reads here.
  if (picked && picked !== RELEASED_LATER && (PICKED_AT_PROCESS as string[]).includes(picked)) return { status: picked, index: c, midQa: false, buying: false };
  if (p.qa && !p.qaDone) return part.qaHeld ? inProcess(c - 1) : { status: READY_FOR_QA, index: c, midQa: true, buying: false };
  return { status: RELEASED_LATER, index: c, midQa: false, buying: false };
}

// Statuses picked for the process a part is at, kept with the earlier processes' counts.
const PICKED_AT_PROCESS: StatusName[] = ["Released", "Gcoded", "In Process 1", IN_PROCESS_LATER, "In Factory", "Post Processing", "Reproduction", "Secondary Production"];

// Part of the pieces failed QA (lib/qa/fail.ts, Harel 2026-12-24): the process it is at already has
// the good pieces counted, and a status is stored beside them. Any count clears the stored status,
// so nothing else looks like this.
export function isRemake(part: StatusInput): boolean {
  if (part.classification === "cots" || !part.designState || !(REMAKE_STATUSES as string[]).includes(storedStatus(part.designState))) return false;
  const needed = statusQuantity(part);
  const at = processesOf(part).find((p) => p.machine && p.done < needed);
  return !!at && at.done > 0;
}
const REMAKE_STATUSES: StatusName[] = ["Released", "In Factory", "Reproduction"];

// Every process's machine, in order (a bought Process 1 is "cots").
export const processMachines = (part: Pick<StatusInput, "process1" | "addedProcesses">) =>
  [part.process1, ...(part.addedProcesses ?? []).map((p) => p.machine)].filter((m): m is string => !!m);

// The status a pick of a grouped status gives this part: Released P2+ / In Process 2+ at the
// process it is at (from Process 2 on), or null when the part has no added process.
export function numberedFor(part: StatusInput, status: string): string | null {
  if (status !== RELEASED_LATER && status !== IN_PROCESS_LATER) return status;
  if (!part.addedProcesses?.length) return null;
  const n = Math.min(Math.max(stageOf(part).index + 1, 2), part.addedProcesses.length + 1);
  return processStatusName(status, n);
}

// The status To Fab's batch menu, section drops and Fab give a part at the process it is at
// (audit 2026-11-25, FAB-1/FAB-2): Released and In Process 1 (or the grouped names) become Released
// P{n} / In Process {n} past Process 1, so the earlier processes keep their counts and QA. A part
// waiting for QA before its next process is still at the one before (no QA is skipped). Factory
// and printer parts keep their place through applyStatus; other statuses go as they are.
export function statusAtProcess(part: StatusInput, status: string): string {
  const plain = status === RELEASED_LATER ? "Released" : status === IN_PROCESS_LATER ? "In Process 1" : status;
  if ((plain !== "Released" && plain !== "In Process 1") || part.classification === "cots" || areaOf(part) || !part.addedProcesses?.length) return plain;
  const stage = stageOf(part);
  const index = Math.min(stage.midQa ? stage.index - 1 : stage.index, part.addedProcesses.length);
  return index < 1 ? plain : processStatusName(plain === "Released" ? RELEASED_LATER : IN_PROCESS_LATER, index + 1);
}

// The process (1 = Process 1) that waits for CAD's QA before it may start, or null: nothing is
// counted there until the QA is approved (audit 2026-11-25, BOM-1). Both a part in a mid-way
// Ready for QA and one held at its process after "No" to "Move to QA?" have one.
export function qaGate(part: StatusInput): number | null {
  if (part.classification === "cots" || !hasProgress(part)) return null;
  const procs = processesOf(part);
  const needed = statusQuantity(part);
  const c = procs.findIndex((p) => p.machine && p.done < needed);
  if (c < 1) return null;
  const p = procs[c];
  return p.qa && !p.qaDone && p.done === 0 ? c + 1 : null;
}

// Whether a change would pass a QA that only the part's QA checklist approves (Harel, 2026-12-17):
// a numbered status (Released P3, In Process 2) picked past a process whose QA isn't approved yet,
// which applyStatus would count as done, or the "QA after" tick taken off the process the part is
// waiting at. Ticking a later process's QA on or off is still anyone's planning.
export function skipsQa(part: StatusInput, change: { status?: string; atProcess?: boolean; addedProcesses?: { machine: string; qa?: boolean; from?: number }[] }): boolean {
  if (part.classification === "cots") return false;
  const added = part.addedProcesses ?? [];
  if (change.status) {
    const numbered = processStatusOf(change.atProcess ? statusAtProcess(part, change.status) : change.status);
    if (numbered && numbered.n - 1 <= added.length && processesOf(part).slice(1, numbered.n).some((p) => p.qa && !p.qaDone)) return true;
  }
  const gate = qaGate(part);
  if (change.addedProcesses && gate) {
    const at = gate - 2; // its place among the added processes
    const was = added[at];
    const now = change.addedProcesses.find((p, i) => (p.from ?? i) === at);
    // A bought Process 1 is always checked before the next one, tick or not (processesOf).
    if (was && now && now.machine === was.machine && !now.qa && !(at === 0 && isCotsProcess(part))) return true;
  }
  return false;
}

// Not released yet: Release (and its Select all) leaves every other part as it is (audit
// 2026-11-25, BOM-4).
export const UNRELEASED: string[] = ["Not Started", "Secondary Production"];
export const isUnreleased = (part: StatusInput) => UNRELEASED.includes(computeStatus(part));

// The machine of the process a made part is at now (its last once all are done), else its first.
export function statusMachine(part: StatusInput): string | null {
  if (part.classification === "cots") return null;
  const procs = processesOf(part);
  const { index } = stageOf(part);
  return procs[Math.min(index, procs.length - 1)]?.machine ?? part.process1;
}

// The Factory Fab factory or team printer the part is at now, or null.
export const factoryOf = (part: StatusInput) => {
  const m = statusMachine(part);
  return isFactoryFabMachine(m) ? m : null;
};
export const printerOf = (part: StatusInput) => {
  const m = statusMachine(part);
  return isPrinter(m) ? getMachine(m!)!.id : null; // by id: an undo can bring "3d-h2d" back (config/machines.ts)
};
export const areaOf = (part: StatusInput): FabArea | null => areaOfMachine(statusMachine(part));

// A COTS part's status on the COTS page and Order List: an arrived part waiting for QA is still
// In Stock there; a bought Process 1 is In Stock once bought (Harel, 2026-11-20).
export function orderStatus(part: StatusInput): CotsStatusName {
  if (part.classification === "cots") return cotsStatusOf(part.designState);
  if (!isCotsProcess(part)) return cotsStatusOf(part.designState);
  const stage = stageOf(part);
  return stage.buying ? (stage.status as CotsStatusName) : hasProgress(part) || stage.index > 0 || isDoneStatus(stage.status) ? COTS_IN_STOCK : cotsStatusOf(part.designState);
}

// A part bought as its Process 1 that hasn't arrived yet: it takes the COTS statuses (Released,
// the Order List...) in the BOM too.
export function buyingNow(part: StatusInput): boolean {
  if (part.classification === "cots" || part.classification === "external" || !isCotsProcess(part) || hasProgress(part)) return false;
  const stage = stageOf(part);
  return stage.index === 0 && !isDoneStatus(stage.status);
}

// On the COTS page and Order List: COTS parts and parts bought as their Process 1.
export const isBought = (part: Pick<StatusInput, "classification" | "process1">) => part.classification === "cots" || (part.classification !== "external" && isCotsProcess(part));

const isDoneStatus = (s: string) => (DONE_STATUSES as string[]).includes(s);

export function computeStatus(part: StatusInput): PartStatus {
  if (part.classification === "cots") {
    const s = cotsStatusOf(part.designState);
    return s === COTS_IN_STOCK && part.cotsQa ? READY_FOR_QA : s;
  }
  const stage = stageOf(part);
  if (stage.buying) return stage.status;
  const status = stage.status as StatusName;
  // A Factory Fab factory's part shows one of the factory statuses, whatever it was set to before.
  // A team 3D printer's part shows one of the print statuses.
  const area = areaOf(part);
  return area === "factory" ? toFactoryStatus(status) : area === "print" ? toPrintStatus(status) : status;
}

// In Robot (Harel, 2026-12-13): every copy of a done part is counted into the robot. A state shown
// on top of In Stock, which it still is everywhere else (lib/assembly/inRobot.ts).
export const IN_ROBOT = "In Robot";
// Copies in the robot are measured against the live CAD quantity: the robot needs all of them,
// however many were released to fab.
export function isInRobot(part: StatusInput): boolean {
  return (part.inRobot ?? 0) >= Math.max(part.quantity, 1) && isDone(part);
}

// The status a pill shows: In Robot over In Stock, else the part's status.
export const displayStatus = (part: StatusInput): string => (isInRobot(part) ? IN_ROBOT : computeStatus(part));

// The part's status as its machine calls it ("Printing" on a 3D printer), with its process
// number ("Released P3", "In Process 3").
export function partStatusLabel(part: StatusInput): string {
  if (isInRobot(part)) return IN_ROBOT;
  const status = computeStatus(part);
  if (part.classification === "cots") return statusText(status);
  const stage = stageOf(part);
  const n = stage.index + 1;
  if (status === RELEASED_LATER || status === IN_PROCESS_LATER) return processStatusName(status, n);
  // A factory's or printer's part at its second or later process.
  if (status === "Released" && n > 1 && hasProgress(part)) return `Released P${n}`;
  return statusLabel(status, statusMachine(part));
}

// Released P2+ to a process that needed QA first: it came back from QA approved, so it starts
// over as a loose Released part on Shop Fab, out of its old batch (Harel, 2026-11-20).
export function releasedAfterQa(part: StatusInput): boolean {
  if (part.classification === "cots") return false;
  const stage = stageOf(part);
  if (stage.status !== RELEASED_LATER || stage.index < 1) return false;
  const p = processesOf(part)[stage.index];
  return !!p?.qa && p.qaDone;
}

// A mid-way Ready for QA (before an added process) isn't done; only the final one is.
export function isMidQa(part: StatusInput): boolean {
  return part.classification !== "cots" && stageOf(part).midQa && computeStatus(part) === READY_FOR_QA;
}

// Where CAD's QA approval sends the part: its next process, else In Stock.
export function qaNext(part: StatusInput): string {
  return isMidQa(part) ? `Released P${stageOf(part).index + 1}` : COTS_IN_STOCK;
}

// A Ready for QA for a part that was just bought (COTS, or bought as its Process 1): the Ready for
// QA box lists these under COTS, the rest under Shop (Harel, 2026-11-20).
export function isBoughtQa(part: StatusInput): boolean {
  if (computeStatus(part) !== READY_FOR_QA) return false;
  if (part.classification === "cots") return true;
  if (!isCotsProcess(part)) return false;
  const stage = stageOf(part);
  return (stage.midQa && stage.index === 1) || !part.addedProcesses?.length;
}

export function isDone(part: StatusInput): boolean {
  return isDoneStatus(computeStatus(part)) && !isMidQa(part);
}

// The write side of the hybrid model: choosing a status from the menu stores it as the design
// state and resets the counters, so the stored status shows again. A numbered status (Released
// P3, In Process 3) counts the processes before it as done; a status the part's factory or printer
// picks at a later process keeps the earlier processes (Harel, 2026-11-20). A shop part with added
// processes does the same: a status picked (or a To Fab drop) at Process 2 or later keeps the
// earlier processes' counts and QA (Harel, 2026-11-26); only Reproduction, a remake, still starts
// over from Process 1. Released and the working statuses keep the pieces already counted on a
// half-made part (Harel, 2026-12-25); any other pick on a part with only Process 1 resets it.
export function applyStatus(status: string, part?: StatusInput) {
  if (!isPickableStatus(status) && !isCotsStatusName(status)) throw new Error(`Unknown status: ${status}`);
  const added = part?.addedProcesses ?? [];
  const needed = part ? statusQuantity(part) : 1;
  const later = processStatusOf(status);
  const made = !!part && part.classification !== "cots";
  // Half made (some pieces counted at the process it is at, a remake's good ones too): they stay
  // counted while it's released and worked on (Harel, 2026-12-25). Reproduction picked by hand is
  // every piece again, and so is a finished part released again (madeBefore in versions/release.ts
  // keeps its count when CAD wants more of it).
  const current = made ? processesOf(part).findIndex((p) => p.machine && p.done < needed) : -1;
  if (part && current >= 0 && processesOf(part)[current].done > 0 && (!later || later.n - 1 === current || isRemake(part))) {
    const group = later?.group ?? status;
    const working = ["Gcoded", "In Process 1", IN_PROCESS_LATER].includes(group);
    if (working || group === RELEASED_LATER || group === "Released" || group === "In Factory")
      return { designState: working ? null : group === "In Factory" ? group : "Released", doneProcess1: part.doneProcess1, addedProcesses: added, qaHeld: false };
  }
  const area = made && !!areaOf(part);
  const shop = made && !area && added.length > 0;
  const keeps = (PICKED_AT_PROCESS as string[]).includes(status) && (area || (shop && status !== "Reproduction"));
  // The process a shop part is at: one waiting for QA before its next process is still at the one
  // before, so a pick never approves that QA.
  const here = (p: StatusInput) => {
    const s = stageOf(p);
    return shop && s.midQa ? s.index - 1 : s.index;
  };
  const at = later ? later.n - 1 : keeps ? here(part!) : 0;
  // Pieces already counted at that process or after it (a remake's good ones) stay counted, unless
  // the part goes back to an earlier process.
  const kept = (p: AddedProcess) => (at >= current && p.done < needed ? p.done : 0);
  if (at > 0 && at <= added.length) {
    return {
      designState: status,
      doneProcess1: needed,
      addedProcesses: added.map((p, i) => ({ ...p, done: i < at - 1 ? needed : status === "Post Processing" ? 0 : kept(p), qaDone: i < at })),
      qaHeld: false,
    };
  }
  // The factory or printer finished its process and the part has more: it moves on from there.
  // A shop part's Ready for QA too (Harel, 2026-11-26): its next process, or the QA before it.
  if (part && (area || shop) && (status === READY_FOR_QA || (area && status === COTS_IN_STOCK))) {
    const index = here(part);
    if (index < added.length) {
      return {
        designState: null,
        doneProcess1: needed,
        addedProcesses: added.map((p, i) => ({ ...p, done: i < index ? needed : p.done, qaDone: i < index || (i === index && !!p.qaDone) })),
        qaHeld: false,
      };
    }
    // A shop part at its last process: every process made, in the final Ready for QA.
    if (shop && index > 0) return { designState: null, doneProcess1: needed, addedProcesses: added.map((p) => ({ ...p, done: needed, qaDone: true })), qaHeld: false };
  }
  return {
    designState: status,
    doneProcess1: 0,
    ...(added.length && { addedProcesses: added.map((p) => ({ ...p, done: 0, qaDone: false })) }),
    qaHeld: false,
  };
}

export { getStatus };
