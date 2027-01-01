import "server-only";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { modelSources } from "@/lib/model/build";
import { RefusedError } from "@/lib/refused";
import { deleteObjects } from "@/lib/storage/cleanup";
import { WIRING_MODEL } from "@/lib/storage/uploads";
import { wiringProblems } from "./check";
import { allKeys, boxKey, madeKey } from "./ticks";
import type { WiringData, WiringLines } from "./types";

// Every write of a robot's wiring (plan/robot-wiring.md). A session with Claude sends it whole; here it's
// kept, shown to the team, ticked and weighed, never edited.

const { robotWirings: wirings, wiringTicks: ticks, robots } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const MODEL_MAX_BYTES = 30 * 2 ** 20;
// How many of a robot's wirings stay, the one the team sees always among them.
const KEEP = 3;

export const newModelKey = (robotId: string) => `wiring/${robotId}/${randomUUID()}.bin.gz`;
export const isModelKey = (robotId: string, key: string) => WIRING_MODEL.test(key) && key.startsWith(`wiring/${robotId}/`);

// Each system's CAD as it's drawn now, to tell later which moved since the wires were laid.
export async function cadNow(robotId: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const s of await modelSources(robotId)) for (const id of s.group.systemIds) out[id] = `${s.wvm}:${s.wvmid}`;
  return out;
}

// One at a time per robot: two sends would take one number, and a show and a clean-up could cross.
const lockRobot = (tx: Tx, robotId: string) => tx.select({ id: robots.id }).from(robots).where(eq(robots.id, robotId)).for("update");

export type NewWiring = { robotId: string; data: WiringData; lines: WiringLines; modelKey: string; modelBytes: number; note: string | null; aiName: string | null; memberId: string };

// Kept for admins only, until one of them shows it.
export async function keepWiring(w: NewWiring): Promise<{ id: string; seq: number }> {
  const problems = wiringProblems(w.data, w.lines);
  if (problems.length) throw new RefusedError(problems.join(". "));
  const cad = await cadNow(w.robotId);
  const { row, gone } = await db.transaction(async (tx) => {
    if (!(await lockRobot(tx, w.robotId)).length) throw new RefusedError("That robot is gone.");
    const [last] = await tx.select({ seq: wirings.seq }).from(wirings).where(eq(wirings.robotId, w.robotId)).orderBy(desc(wirings.seq)).limit(1);
    const [row] = await tx
      .insert(wirings)
      .values({ robotId: w.robotId, seq: (last?.seq ?? 0) + 1, data: w.data, lines: w.lines, modelKey: w.modelKey, modelBytes: w.modelBytes, cad, note: w.note, aiName: w.aiName, createdBy: w.memberId })
      .returning({ id: wirings.id, seq: wirings.seq });
    const all = await tx.select({ id: wirings.id, key: wirings.modelKey, shownAt: wirings.shownAt }).from(wirings).where(eq(wirings.robotId, w.robotId)).orderBy(desc(wirings.seq));
    const shown = shownOf(all);
    const gone = all.slice(KEEP).filter((r) => r.id !== shown?.id);
    if (gone.length)
      await tx.delete(wirings).where(
        inArray(
          wirings.id,
          gone.map((r) => r.id),
        ),
      );
    return { row, gone: gone.map((r) => r.key) };
  });
  await deleteObjects(gone);
  return row;
}

// The one the team sees: shown last, which an admin can also make an older one.
export function shownOf<T extends { shownAt: Date | null }>(rows: T[]): T | null {
  return rows.reduce<T | null>((best, r) => (r.shownAt && (!best || r.shownAt > best.shownAt!) ? r : best), null);
}

export async function showWiring(robotId: string, id: string): Promise<number> {
  const [row] = await db
    .update(wirings)
    .set({ shownAt: sql`now()` })
    .where(and(eq(wirings.id, id), eq(wirings.robotId, robotId)))
    .returning({ seq: wirings.seq });
  if (!row) throw new RefusedError("That wiring is gone. Reload the page.");
  return row.seq;
}

// Takes the wiring off the team's page: all of them, or the one shown before would come back by itself.
export async function hideWiring(robotId: string) {
  await db
    .update(wirings)
    .set({ shownAt: null })
    .where(and(eq(wirings.robotId, robotId), isNotNull(wirings.shownAt)));
}

// Only what one of the robot's kept wirings has can be ticked.
export async function setTicks(robotId: string, keys: string[], on: boolean, memberId: string) {
  const rows = await db.select({ data: wirings.data }).from(wirings).where(eq(wirings.robotId, robotId));
  const known = new Set(rows.flatMap((r) => [...allKeys(r.data), ...r.data.cables.map(madeKey), ...r.data.boxes.map((b) => boxKey(b.name))]));
  const own = [...new Set(keys)].filter((k) => known.has(k));
  if (!own.length) throw new RefusedError("The wiring changed. Reload the page.");
  if (on) await db.insert(ticks).values(own.map((key) => ({ robotId, key, memberId }))).onConflictDoNothing();
  else await db.delete(ticks).where(and(eq(ticks.robotId, robotId), inArray(ticks.key, own)));
}
