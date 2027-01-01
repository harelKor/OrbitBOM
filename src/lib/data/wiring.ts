import "server-only";
import { and, asc, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { cadNow, shownOf } from "@/lib/wiring/store";
import type { WiringData } from "@/lib/wiring/types";
import { weighWiring, WEIGHT_KEY, type WiringWeight } from "@/lib/wiring/weight";
import { cachedQuery } from "./cache";

// What the Wiring page shows (plan/robot-wiring.md). Database only, no Onshape.

const { robotWirings: wirings, wiringTicks, partWeights, members, systems } = schema;

export type WiringVersion = { id: string; seq: number; note: string | null; aiName: string | null; by: string | null; at: string; shown: boolean };
export type WiringTick = { name: string | null; at: string };
export type WiringPage = {
  version: WiringVersion;
  data: WiringData;
  typed: Record<string, number>; // grams members typed, by name
  ticks: Record<string, WiringTick>;
  moved: string[]; // systems whose CAD changed since
  versions: WiringVersion[]; // admins: the kept ones, newest first
};

// Light: every page's side menu asks which robots have one.
export async function robotsWired(): Promise<Map<string, { shown: boolean }>> {
  const rows = await cachedQuery(
    db
      .select({ robotId: wirings.robotId, shown: sql<boolean>`bool_or(${wirings.shownAt} is not null)` })
      .from(wirings)
      .groupBy(wirings.robotId),
    ["robot_wirings"],
  );
  return new Map(rows.map((r) => [r.robotId, { shown: r.shown }]));
}

export async function typedWeights(): Promise<Record<string, number>> {
  const rows = await db.select({ key: partWeights.key, grams: partWeights.grams }).from(partWeights).where(sql`starts_with(${partWeights.key}, ${WEIGHT_KEY})`);
  return Object.fromEntries(rows.map((r) => [r.key.slice(WEIGHT_KEY.length), r.grams]));
}

export async function listTicks(robotId: string): Promise<Record<string, WiringTick>> {
  const rows = await db.select({ key: wiringTicks.key, name: members.name, at: wiringTicks.at }).from(wiringTicks).leftJoin(members, eq(members.id, wiringTicks.memberId)).where(eq(wiringTicks.robotId, robotId));
  return Object.fromEntries(rows.map((r) => [r.key, { name: r.name, at: r.at.toISOString() }]));
}

// `admin`: sees the newest one even when the team doesn't yet, and any kept one it asks for.
export async function loadWiring(robotId: string, { admin = false, pick = null }: { admin?: boolean; pick?: string | null } = {}): Promise<WiringPage | null> {
  const rows = await db
    .select({ id: wirings.id, seq: wirings.seq, note: wirings.note, aiName: wirings.aiName, by: members.name, at: wirings.createdAt, shownAt: wirings.shownAt })
    .from(wirings)
    .leftJoin(members, eq(members.id, wirings.createdBy))
    .where(eq(wirings.robotId, robotId))
    .orderBy(desc(wirings.seq));
  const shown = shownOf(rows);
  const row = admin ? (rows.find((r) => r.id === pick) ?? rows[0]) : shown;
  if (!row) return null;
  const [[own], typed, ticks, now, names] = await Promise.all([
    db.select({ data: wirings.data, cad: wirings.cad }).from(wirings).where(eq(wirings.id, row.id)),
    typedWeights(),
    listTicks(robotId),
    cadNow(robotId),
    db.select({ id: systems.id, name: systems.name }).from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.name)),
  ]);
  if (!own) return null;
  const version = (r: (typeof rows)[number]): WiringVersion => ({ id: r.id, seq: r.seq, note: r.note, aiName: r.aiName, by: r.by, at: r.at.toISOString(), shown: r.id === shown?.id });
  return {
    version: version(row),
    data: own.data,
    typed,
    ticks,
    moved: names.filter((s) => own.cad[s.id] !== now[s.id]).map((s) => s.name),
    versions: admin ? rows.map(version) : [],
  };
}

// The wires' own part of the robot's weight: the wiring the team sees. Null: none, or a Basepart.
export async function wiringWeight(robotId: string, kind: ModelKind = "final"): Promise<WiringWeight | null> {
  if (kind !== "final") return null;
  const [[row], typed] = await Promise.all([
    db
      .select({ weight: sql<WiringData["weight"]>`${wirings.data} -> 'weight'` })
      .from(wirings)
      .where(and(eq(wirings.robotId, robotId), isNotNull(wirings.shownAt)))
      .orderBy(desc(wirings.shownAt))
      .limit(1),
    typedWeights(),
  ]);
  return row ? weighWiring(row.weight, typed) : null;
}

// The robot without its wires, from its newest Design check, and how much it may weigh.
export async function weighedCad(robotId: string): Promise<{ cadG: number | null; limitKg: number | null }> {
  const { designChecks, robots } = schema;
  const [[check], [robot]] = await Promise.all([
    db
      .select({ g: sql<number | null>`(${designChecks.results} -> 'weight' ->> 'totalG')::float8` })
      .from(designChecks)
      .where(and(eq(designChecks.robotId, robotId), eq(designChecks.model, "final")))
      .orderBy(desc(designChecks.createdAt))
      .limit(1),
    db.select({ limits: robots.checkLimits }).from(robots).where(eq(robots.id, robotId)),
  ]);
  return { cadG: check?.g ?? null, limitKg: robot?.limits?.weightKg ?? null };
}
