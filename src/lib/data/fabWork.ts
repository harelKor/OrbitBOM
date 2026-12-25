import "server-only";
import { and, desc, eq, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { areaOfMachine } from "@/config/machines";
import { CUTS_PLATES } from "@/config/fabTimes";
import { db, schema } from "@/db";
import type { FabTimeWork } from "@/db/schema";
import { fabStage } from "@/lib/fab";
import { atMachine } from "@/lib/fab/batchRun";
import { judge, type Judged, type Work } from "@/lib/fab/estimate";
import { gcodeTime, type GcodeTime } from "@/lib/fab/gcodeTime";
import { measureParts } from "@/lib/review/review";
import { isMidQa, processesOf, stageOf, statusMachine, statusQuantity } from "@/lib/status";
import { getObject, objectSize, storageConfigured } from "@/lib/storage/r2";

// The shop's work and how long past batches took, for Claude to estimate from (get_fab_work;
// plan/fab-time-estimates.md). No page reads this, and it makes no Onshape calls.

const { fabTimes, groupFiles, groupMembers, partGroups, parts, robots, systems } = schema;
type Part = typeof parts.$inferSelect;
export type WaitingPart = { part: Part; robot: string; system: string; machine: string; left: number; making: boolean; batch: { id: string; name: string } | null };

// Every part at a shop machine that isn't made there yet, over all robots in use (or one): a
// machine is shared, so its queue is everyone's.
export async function waitingWork(where: { robotId?: string; machine?: string; batchId?: string }): Promise<WaitingPart[]> {
  const rows = await db
    .select({ part: parts, robotId: robots.id, robot: robots.name, system: systems.name })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .innerJoin(robots, eq(robots.id, systems.robotId))
    .where(
      and(
        isNull(parts.removedFromCadAt),
        ne(parts.classification, "cots"),
        isNull(parts.fabFinishedAt),
        where.robotId ? eq(robots.id, where.robotId) : or(isNull(robots.folder), ne(robots.folder, "old")),
        where.batchId ? inArray(parts.id, db.select({ id: groupMembers.partId }).from(groupMembers).where(eq(groupMembers.groupId, where.batchId))) : undefined,
      ),
    );
  const waiting = rows.flatMap((r) => {
    const machine = statusMachine(r.part);
    // Waiting for QA before its next machine: nobody can cut it yet.
    if (!machine || !fabStage(r.part) || isMidQa(r.part) || (where.machine && machine !== where.machine)) return [];
    const { at } = atMachine(r.part, machine);
    if (at === "made") return [];
    const done = processesOf(r.part)[stageOf(r.part).index]?.done ?? 0;
    return [{ ...r, machine, left: statusQuantity(r.part) - done, making: at === "making" }];
  });
  const batches = waiting.length
    ? await db
        .select({ partId: groupMembers.partId, id: partGroups.id, name: partGroups.name, machine: partGroups.machine })
        .from(groupMembers)
        .innerJoin(partGroups, eq(partGroups.id, groupMembers.groupId))
        .where(and(isNotNull(partGroups.machine), inArray(groupMembers.partId, waiting.map((w) => w.part.id))))
    : [];
  const sized = await measured(waiting);
  return waiting.map((w) => {
    const b = batches.find((x) => x.partId === w.part.id && x.machine === w.machine);
    return { part: sized.get(w.part.id) ?? w.part, robot: w.robot, system: w.system, machine: w.machine, left: w.left, making: w.making, batch: b ? { id: b.id, name: b.name } : null };
  });
}

// The parts with their shape measured, from each robot's kept 3D model.
async function measured(rows: { part: Part; robotId: string }[]) {
  const byRobot = new Map<string, Part[]>();
  for (const r of rows) byRobot.set(r.robotId, [...(byRobot.get(r.robotId) ?? []), r.part]);
  const out = new Map<string, Part>();
  for (const [robotId, list] of byRobot) for (const p of await measureParts(robotId, list)) out.set(p.id, p);
  return out;
}

const cutOf = (cut: { mm: number; t: number }) => (cut.mm / 1000) * cut.t;

// A set of parts as one amount of work: metres × mm of plate when the machine cuts plates and all of
// them are measured ones, else pieces.
export function workAmount(machine: string, list: FabTimeWork): Work | null {
  const pieces = list.reduce((n, w) => n + w.qty, 0);
  if (!pieces) return null;
  if (CUTS_PLATES.includes(machine) && list.every((w) => w.cut)) return { unit: "cut", amount: list.reduce((n, w) => n + cutOf(w.cut!) * w.qty, 0) };
  return { unit: "pieces", amount: pieces };
}

export type PastBatch = Judged & { name: string; groupId: string | null; stock: string | null; pieces: number; parts: FabTimeWork; note: string | null };

// Every batch timed (on one machine), newest first, with which ones to learn from.
export async function pastBatches(machine?: string): Promise<PastBatch[]> {
  const rows = await db.select().from(fabTimes).where(machine ? eq(fabTimes.machine, machine) : undefined).orderBy(desc(fabTimes.startedAt));
  // A plate not measured by its finish takes the shape it has now.
  const bare = [...new Set(rows.flatMap((r) => r.work.filter((w) => !w.cut).map((w) => w.partId)))];
  const found = bare.length
    ? await db.select({ part: parts, robotId: systems.robotId }).from(parts).innerJoin(systems, eq(systems.id, parts.systemId)).where(inArray(parts.id, bare))
    : [];
  const now = await measured(found);
  const filled = rows.map((r) => ({ ...r, parts: r.work.map((w) => (w.cut ? w : { ...w, cut: now.get(w.partId)?.geometry?.cut })) }));
  const judged = judge(filled.map((r) => ({ id: r.id, machine: r.machine, startedAt: r.startedAt, finishedAt: r.finishedAt, minutes: r.minutes, leftOut: r.leftOut, work: workAmount(r.machine, r.parts) })));
  return judged.map((j, i) => {
    const { name, groupId, stock, pieces, parts: list, note } = filled[i];
    return { ...j, name, groupId, stock, pieces, parts: list, note };
  });
}

const MAX_GCODE = 15 * 1024 * 1024; // the server has one small CPU

// A batch's G-code read for time. `null`: it has none.
export async function batchGcode(groupId: string): Promise<{ file: string; time: GcodeTime | null; problem?: string } | null> {
  const [f] = await db.select().from(groupFiles).where(and(eq(groupFiles.groupId, groupId), eq(groupFiles.type, "gcode")));
  if (!f) return null;
  if (!storageConfigured()) return { file: f.filename, time: null, problem: "File storage isn't set up." };
  const size = await objectSize(f.r2Key);
  if (size === null || size > MAX_GCODE) return { file: f.filename, time: null, problem: size === null ? "The file is gone from storage." : "The file is too big to read here." };
  const res = await getObject(f.r2Key);
  const time = res && gcodeTime(await res.text());
  return time ? { file: f.filename, time } : { file: f.filename, time: null, problem: "It isn't G-code this can read." };
}

export async function shopBatch(id: string) {
  const [b] = await db.select({ id: partGroups.id, name: partGroups.name, machine: partGroups.machine }).from(partGroups).where(eq(partGroups.id, id));
  return b?.machine && !areaOfMachine(b.machine) ? { ...b, machine: b.machine } : null;
}
