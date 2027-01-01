import type { BuildView } from "@/lib/print/build";
import type { Priority } from "@/config/priorities";
import { IN_PROCESS_LATER, RELEASED_LATER, STATUSES, type StatusName } from "@/config/statuses";
import { type CardPart } from "@/components/bom/types";
import { FINISHED_STATUS, IN_PROCESS_STATUS, JOIN_STATUSES, READY_STATUS, fabStage, isFabFinished, machinesOf, type BatchNeed } from "@/lib/fab";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { computeStatus, isDone, processesOf, statusMachine } from "@/lib/status";
import { statusTint, tint } from "@/components/ui/statusTint";
import type { BatchStockInfo } from "@/lib/fab/stockPlan";
import type { PackView } from "@/lib/factory/packSent";
import { waitsForBatch } from "@/lib/fab/suggestBatches";

// To Fab's rules, without React: batches, stages, colours and what a part takes from its batch.

// Cards (the default) or List: horizontal rows, batches folding open below their row.
export type FabLayout = "cards" | "list";

// Finished shows this week's batches and parts; the rest folds under "Earlier" (FAB-12, audit
// 2026-12-20). The shop's week starts on Sunday, in Israel's time on every device and the server.
const israelDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(d);
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// The day this week started ("2026-12-20"), as YYYY-MM-DD in Israel.
export function weekStartDay(now = new Date()): string {
  const parts = Object.fromEntries(israelDay(now).map((p) => [p.type, p.value]));
  const back = WEEKDAYS.indexOf(parts.weekday);
  return new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - Math.max(back, 0))).toISOString().slice(0, 10);
}
const dayOf = (d: Date) => {
  const parts = Object.fromEntries(israelDay(d).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
// Finished this week: made since `week` (weekStartDay). A part with no time (made before the time
// was kept) is earlier.
export const finishedSince = (p: Pick<CardPart, "fabFinishedAt">, week: string) => !!p.fabFinishedAt && dayOf(new Date(p.fabFinishedAt)) >= week;

export type Batch = {
  id: string;
  name: string;
  machine: string | null;
  madeBy: string | null;
  printer?: string | null; // a 3D Printing batch's own printer (batchPrinters in config/machines.ts)
  build?: BuildView | null; // a Bambu pack's build made by Claude (lib/print/build.ts)
  priority: Priority;
  gcode: { id: string; filename: string; olderThan?: string[] } | null; // `olderThan`: its parts that changed after it was uploaded
  createdAt: string; // ISO; a closed batch shows its date
  need?: BatchNeed | null; // the assembly steps that wait for it, for the order (batchOrder in lib/fab.ts)
  stock?: BatchStockInfo | null; // the sheet it took (lib/fab/batchStock.ts); null: nothing to ask about
  sent?: PackView | null; // a factory pack's: what the factory was sent (lib/factory/packSent.ts)
  onshapeLayoutUrl?: string | null; // the batch's "Batch - <name>" assembly in Onshape, once made
  onshapeLayoutOld?: boolean; // the batch or its parts changed since
};

// A batch's priority colours all its text. "normal" (the default) is no priority; the shop's three
// levels use the stored critical / high / low.
export const BATCH_PRIORITIES = [
  { value: "critical", label: "High", color: "#dc2626" },
  { value: "high", label: "Mid", color: "#ea580c" },
  { value: "low", label: "Low", color: "#ca8a04" },
] as const satisfies readonly { value: Priority; label: string; color: string }[];
export const priorityColor = (p: Priority) => BATCH_PRIORITIES.find((x) => x.value === p)?.color;

// A batch with mixed statuses takes the colour of its least advanced part (finished parts last).
export const STATUS_RANK = new Map<string, number>(STATUSES.map((s, i) => [s.name, i]));
export const rank = (p: CardPart) => (isFabFinished(p) ? Infinity : (STATUS_RANK.get(computeStatus(p)) ?? 0));

// Dragging cards or batches between sections sets their status. Released holds loose parts only;
// Batched holds batches only (their parts are still Released: it is a To Fab section, not a status).
export const DRAG_TYPE = "application/x-orbit-parts";
export const SECTION_STATUS = { ready: READY_STATUS, readyToFab: READY_STATUS, inProcess: IN_PROCESS_STATUS, finished: FINISHED_STATUS } as const;
export type Stage = keyof typeof SECTION_STATUS;
// What a drag carries: the parts, the section they come from (dropping back there does nothing),
// the batch they come from and whether it is the whole batch.
export type DragLoad = { ids: string[]; from: Stage | null; batch: string | null; whole: boolean };
export const partStage = (p: CardPart): Stage | null => (isFabFinished(p) ? "finished" : fabStage(p));

// A batch sits in Batched while any part still waits to start, then in In process, and in
// Finished once every part is done.
// One with no parts left is only shown while its sheet is out: in In process, until that's answered.
// `machine`: its own. Parts that wait for it as their second one (Released P2+) wait in Batched too.
export const batchStage = (members: CardPart[], machine?: string | null): Stage =>
  !members.length
    ? "inProcess"
    : machine && members.every((p) => waitsForBatch(p) && statusMachine(p) === machine)
    ? "readyToFab"
    : members.every(isDone)
    ? "finished"
    : members.some((p) => fabStage(p) === "ready") || !members.some((p) => fabStage(p) === "inProcess")
      ? "readyToFab"
      : "inProcess";

export const POST_PROCESSING: StatusName = "Post Processing";
export const isPostProcessing = (p: CardPart) => computeStatus(p) === POST_PROCESSING;

// Cards take their status's colour; a batch takes it when all its parts share one status. On To
// Fab, finished parts and batches are painted green whatever their status.
export const FINISHED_COLOR = "#16a34a";
// On To Fab, Released parts are plain: leads hand them out as batches, and Batched takes the colour.
const PLAIN: React.CSSProperties = {};
export const fabTint = (p: CardPart) => (isFabFinished(p) ? tint(FINISHED_COLOR) : computeStatus(p) === READY_STATUS ? PLAIN : statusTint(computeStatus(p)));

export const common = (lists: string[][]) => (lists.length ? lists.reduce((acc, l) => acc.filter((m) => l.includes(m))) : []);

// The material filter boxes go by the exact material ("3mm 6061-T6"); NO_MATERIAL stands for none.
export const NO_MATERIAL_KEY = "none";
export const materialKeyOf = (p: CardPart) => p.material || NO_MATERIAL_KEY;

// A batch part with no machine or no material can take them from the rest of the batch: the
// material of a part that has one, and the machines of a part that has them (else the batch's).
export function inheritFromBatch(p: CardPart, batch: Batch, members: CardPart[]): PartChanges | null {
  const others = members.filter((m) => m.id !== p.id);
  const changes: PartChanges = {};
  const material = others.find((m) => m.material)?.material;
  if (!p.material && material) changes.material = material;
  if (!machinesOf(p).length) {
    const donor = others.find((m) => machinesOf(m).length > 0);
    if (donor) Object.assign(changes, { process1: donor.process1, addedProcesses: donor.addedProcesses.map((a) => ({ machine: a.machine, qa: a.qa })) });
    else if (batch.machine) changes.process1 = batch.machine;
  }
  return Object.keys(changes).length ? changes : null;
}

// A released part on To Fab shows the state it was released at (plan/fab-version-lock.md): its
// amount and picture then, and a red Changed tag when the BOM has moved past it since.
export function fabState(p: CardPart): CardPart {
  const lock = p.fabLock;
  if (!lock) return p;
  return { ...p, quantity: lock.quantity, thumbUrl: lock.thumbUrl ?? p.thumbUrl, fabView: { changed: lock.outdated, bomQuantity: p.quantity } };
}

// The status a part joining a batch takes: the batch's least advanced unfinished one, or null when it
// keeps its own (JOIN_STATUSES; or every part of the batch is done). A CNC batch's Released P2+ / In
// Process 2+ is sent as Released / In Process 1 with `atProcess`, so each part takes it at its own
// process (audit 2026-11-25, FAB-2).
export function joinStatus(members: CardPart[]): StatusName | null {
  const open = members.filter((p) => !isDone(p));
  if (!open.length) return null;
  const s = computeStatus(open.reduce((a, p) => (rank(p) < rank(a) ? p : a), open[0])) as StatusName;
  const plain = s === RELEASED_LATER ? READY_STATUS : s === IN_PROCESS_LATER ? IN_PROCESS_STATUS : s;
  return JOIN_STATUSES.includes(plain) ? plain : null;
}

// How many of these parts a status change would take counted pieces from (a drag back to Ready to
// Fab, or a part half made dropped on Finished): To Fab asks first (audit 2026-11-25, FAB-2).
export function countsCleared(parts: CardPart[], changes: PartChanges): number {
  const made = (p: Parameters<typeof processesOf>[0]) => processesOf(p).reduce((n, x) => n + x.done, 0);
  return parts.filter((p) => made({ ...p, ...planPartUpdate(p, changes, "ui").set }) < made(p)).length;
}

// A To Fab status change (batch menu, section drop): at the process each part is at.
export const atProcess = (status: StatusName): PartChanges => ({ status, atProcess: true });

// To Fab's Fab picks loose parts waiting under Released, or for their next machine (Released P2+), only
// (audit 2026-11-25, FAB-3): a finished, in-process or not-released card would lose its place in the batch.
export const canBatch = waitsForBatch;
