import { getMachine } from "@/config/machines";
import { PRIORITIES } from "@/config/priorities";
import { IN_PROCESS_LATER, READY_FOR_QA } from "@/config/statuses";
import type { CardPart } from "@/components/bom/types";
import { POST_PROCESSING, type Batch } from "@/components/fab/fabModel";
import { fabCounts, fabStage, stockOf } from "@/lib/fab";
import { computeStatus, isMidQa, stageOf, statusMachine, statusQuantity } from "@/lib/status";

// Shop Fab's Work view, without React (plan/shop-fab-work.md). Plan (FabView) shows parts by their
// status, for whoever hands work out. Work shows jobs by machine, for whoever stands at it: what is
// at this machine now, who is on it, what comes next. A job is one machine's work: it leaves the
// list when that machine is done with it, while the part goes on to its next machine as a new job.
// Nothing here is saved; it is all read from the parts' counts and the batches they are in.

// Where one part is on the shop floor right now.
// todo: waits to be started at `machine`; doing: being made there; made: every piece is counted
// there and it waits for "Finish"; post: Post Processing; qa: waits for CAD's QA between machines.
export type Place = { machine: string; state: "todo" | "doing" | "made" | "post" | "qa"; n: number; made: number; full: number };

const DOING: readonly string[] = ["In Process 1", IN_PROCESS_LATER];

export function placeOfPart(p: CardPart): Place | null {
  if (!fabStage(p)) return null; // not released, bought, at a factory or printer, or finished
  const machine = statusMachine(p);
  if (!machine) return null;
  const full = statusQuantity(p);
  const { current, counted, made } = fabCounts(p);
  // A part between machines waits for QA at the one it comes from.
  if (isMidQa(p)) {
    const from = counted ?? { n: 1, machine };
    return { machine: from.machine, state: "qa", n: from.n, made: full, full };
  }
  // "No" to "Move to QA?": counted to the end, kept at its machine until someone finishes it. The
  // process it is at is the last one counted (its next one may be waiting for QA).
  if (p.qaHeld && computeStatus({ ...p, qaHeld: false }) === READY_FOR_QA) {
    const at = counted ?? { n: 1, machine };
    return { machine: at.machine, state: "made", n: at.n, made: full, full };
  }
  const n = current?.n ?? stageOf(p).index + 1;
  const status = computeStatus(p);
  if (status === POST_PROCESSING) return { machine, state: "post", n, made: full, full };
  return { machine, state: DOING.includes(status) ? "doing" : "todo", n, made, full };
}

export type Placed = { part: CardPart; at: Place };

export type Job = {
  key: string; // the batch's id, or "loose:<machine>:<material>" for parts nobody has yet
  batch: Batch | null;
  machine: string;
  material: string | null;
  parts: Placed[]; // still at this machine
  gone: number; // the batch's parts this machine has finished with
  state: "todo" | "doing" | "made";
  maker: string | null;
  mine: boolean;
  made: number; // pieces
  full: number;
};

export const LOOSE = "loose:";
const AT_MACHINE: readonly Place["state"][] = ["todo", "doing", "made"];

// Every job on the floor. A batch is a job at its own machine, holding the parts still there; its
// parts that moved on, and parts in no batch, are loose at the machine they are at, one job per
// stock (a batch is one stock too, so taking the job makes one batch).
export function jobsOf(parts: CardPart[], batches: Batch[], me: string): Job[] {
  const placed = parts.flatMap((part) => {
    const at = placeOfPart(part);
    return at && AT_MACHINE.includes(at.state) ? [{ part, at }] : [];
  });
  const jobs: Job[] = [];
  const taken = new Set<string>();
  for (const b of batches) {
    if (!b.machine) continue;
    const inBatch = (p: CardPart) => p.groups.some((g) => g.id === b.id);
    const here = placed.filter((x) => x.at.machine === b.machine && inBatch(x.part) && !taken.has(x.part.id));
    if (!here.length) continue;
    here.forEach((x) => taken.add(x.part.id));
    jobs.push(jobFrom(b.id, b, here, parts.filter(inBatch).length - here.length, me));
  }
  const loose = new Map<string, Placed[]>();
  for (const x of placed) {
    if (taken.has(x.part.id)) continue;
    const key = `${LOOSE}${x.at.machine}:${stockOf(x.part) ?? ""}`;
    loose.set(key, [...(loose.get(key) ?? []), x]);
  }
  for (const [key, list] of loose) jobs.push(jobFrom(key, null, list, 0, me));
  return jobs.sort(byUrgency);
}

function jobFrom(key: string, batch: Batch | null, parts: Placed[], gone: number, me: string): Job {
  const states = parts.map((x) => x.at.state);
  const maker = batch?.madeBy ?? null;
  return {
    key,
    batch,
    machine: parts[0].at.machine,
    material: parts.map((x) => stockOf(x.part)).find(Boolean) ?? null,
    parts,
    gone,
    state: states.every((s) => s === "made") ? "made" : states.every((s) => s === "todo") ? "todo" : "doing",
    maker,
    mine: !!maker && maker === me,
    made: parts.reduce((n, x) => n + x.at.made, 0),
    full: parts.reduce((n, x) => n + x.at.full, 0),
  };
}

// How many days a job has waited with nobody starting it, once that's worth a word (0 before): parts
// that went Released and were forgotten are what holds a robot up (2026-12-25).
export const STUCK_DAYS = 5;
export function stuckFor(job: Pick<Job, "state" | "parts">, now: number): number {
  if (job.state !== "todo") return 0;
  const since = job.parts.flatMap((x) => (x.part.stageAt ? [new Date(x.part.stageAt).getTime()] : []));
  const days = since.length ? Math.floor((now - Math.min(...since)) / 86_400_000) : 0;
  return days >= STUCK_DAYS ? days : 0;
}

// First things first: yours, then by priority, then parts QA sent back, then the oldest batch.
const fixing = (j: Job) => j.parts.some((x) => ["Reproduction", "Secondary Production"].includes(computeStatus(x.part)));
const urgency = (j: Job) => PRIORITIES.indexOf(j.batch?.priority ?? "normal");
function byUrgency(a: Job, b: Job): number {
  return (
    Number(b.mine) - Number(a.mine) ||
    urgency(a) - urgency(b) ||
    Number(fixing(b)) - Number(fixing(a)) ||
    (a.batch?.createdAt ?? "~").localeCompare(b.batch?.createdAt ?? "~") ||
    a.key.localeCompare(b.key)
  );
}

// The parts on their way to a machine: a later process of theirs is there, and they aren't yet.
export type Coming = { part: CardPart; from: string; qa: boolean };
export function comingTo(parts: CardPart[], machine: string): Coming[] {
  return parts.flatMap((part) => {
    const at = placeOfPart(part);
    if (!at) return [];
    const later = fabCounts(part).slots.some((s) => s.n > at.n && s.machine === machine);
    return later ? [{ part, from: at.machine, qa: at.state === "qa" }] : [];
  });
}

export const inPost = (parts: CardPart[]): Placed[] =>
  parts.flatMap((part) => {
    const at = placeOfPart(part);
    return at?.state === "post" ? [{ part, at }] : [];
  });

// Released parts Work can't show at a machine: they have none, or no material to batch them by. A
// lead sets them up in Plan.
export const notSetUp = (parts: CardPart[]) => parts.filter((p) => fabStage(p) === "ready" && (!statusMachine(p) || !stockOf(p)));

// The machine a part goes to after the one it is at, and whether CAD checks it in between; null
// when this is its last.
export function nextStop({ part, at }: Placed): { machine: string; qa: boolean } | null {
  const next = fabCounts(part).slots.find((s) => s.n > at.n);
  if (!next) return null;
  return { machine: next.machine, qa: !!part.addedProcesses[next.n - 2]?.qa };
}

// What each machine needs beside the drawing. Auto Layout is for the CNC only (Harel, 2026-12-23),
// and nests plates, so not for tube, shaft or block; the laser cuts the batch's flat DXFs; the
// others work from the drawing alone.
export type Tool = "gcode" | "layout" | "dxf";
const NOT_FLAT = /tube|extrusion|shaft|block|cylinder|\bhex\b|\brod\b/i;
export function toolsFor(job: Pick<Job, "machine" | "material">): Tool[] {
  if (job.machine === "cnc") return NOT_FLAT.test(job.material ?? "") ? ["gcode"] : ["gcode", "layout"];
  return job.machine === "laser" ? ["dxf"] : [];
}

// A machine worked by hand from the drawing: a missing drawing there is worth a warning.
export const needsDrawing = (machine: string) => getMachine(machine)?.cadFormat === "PDF";

// Everything started and not finished, by system: at the end of the day each part goes to its
// system's drawer (the In Process boxes are for work hours only; Harel, 2026-12-23).
export type PutAway = { systemId: string; systemName: string; parts: Placed[] };
export function putAway(parts: CardPart[]): PutAway[] {
  const by = new Map<string, PutAway>();
  for (const part of parts) {
    const at = placeOfPart(part);
    // Not started yet: there is nothing of it to put away.
    if (!at || (at.state === "todo" && at.n === 1)) continue;
    const entry = by.get(part.systemId) ?? { systemId: part.systemId, systemName: part.systemName, parts: [] };
    entry.parts.push({ part, at });
    by.set(part.systemId, entry);
  }
  return [...by.values()].sort((a, b) => a.systemName.localeCompare(b.systemName, undefined, { numeric: true }));
}
