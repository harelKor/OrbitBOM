import "server-only";
import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { branchRobotLabel } from "@/config/robotKinds";
import { loadRobotNumbers } from "@/lib/data/integration";
import { hasCapability } from "@/lib/mode";
import { bomModelRef } from "@/lib/model/build";
import { newestCadVersionsOf } from "@/lib/onshape/insert";
import { parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { linkedAt } from "@/lib/panel/linked";
import { overlapsBetween, type KnownVersion, type RobotNumbersNow, type RobotSystem, type WholeRobot } from "@/lib/panel/wholeRobot";
import { branchOf } from "@/lib/versions/branches";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { versionLabel } from "@/lib/versions/label";

const { cadUpdates, designCheckIgnores, designChecks, robots, systems, systemVersions } = schema;

const tabOf = (url: string | null) => {
  const r = url ? parseOnshapeUrl(url) : null;
  return r?.eid ? { did: r.did, eid: r.eid } : null;
};

// Insert and Update in the robot's assembly are every CAD member's (Harel, 2027-01-01).
export const canMoveSystems = async (member: { isAdmin: boolean }) => member.isAdmin || (await hasCapability("sync")) || (await hasCapability("shape"));

// The robot whose Final assembly is open. Robot A's and Robot B's share their documents as branches, so the workspace counts.
export async function robotAt(ref: OnshapeRef, robotId: string): Promise<boolean> {
  const [rows, kept] = await Promise.all([db.select({ id: robots.id, kind: robots.kind, final: robots.mainAssemblyUrl }).from(robots).where(eq(robots.id, robotId)), ref.wvm === "v" ? keptDocVersions(ref.did) : null]);
  return !!linkedAt(rows, (r) => [r.final], (r) => r.kind, ref, kept).hit;
}

// The robot's systems and every version OrbitParts read them at, for telling which one stands in the robot's assembly.
// Our database only; what's in the assembly is read by the member's own page.
export async function loadWholeRobot(robotId: string): Promise<WholeRobot | null> {
  const [[robot], rows, newest, cad, bom] = await Promise.all([
    db.select({ name: robots.name, kind: robots.kind }).from(robots).where(eq(robots.id, robotId)),
    db
      .select({ id: systems.id, name: systems.name, final: systems.assemblyUrl, finalKind: systems.finalKind, basepart: systems.basepartUrl })
      .from(systems)
      .where(and(eq(systems.robotId, robotId), isNull(systems.retired)))
      .orderBy(asc(systems.name)),
    newestCadVersionsOf({ robotId }, "final"),
    db
      .select({ systemId: cadUpdates.systemId, vid: cadUpdates.onshapeVersionId, mv: cadUpdates.microversion, label: cadUpdates.label, at: cadUpdates.createdAt })
      .from(cadUpdates)
      .innerJoin(systems, eq(systems.id, cadUpdates.systemId))
      .where(and(eq(systems.robotId, robotId), eq(cadUpdates.model, "final"), isNotNull(cadUpdates.onshapeVersionId))),
    db
      .select({ systemId: systemVersions.systemId, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, at: systemVersions.committedAt })
      .from(systemVersions)
      .innerJoin(systems, eq(systems.id, systemVersions.systemId))
      .where(and(eq(systems.robotId, robotId), eq(systemVersions.state, "committed"), isNotNull(systemVersions.committedAt))),
  ]);
  if (!robot) return null;
  return {
    robotId,
    name: robot.name,
    label: branchRobotLabel(robot.kind),
    systems: rows.map((s): RobotSystem => {
      const link = s.final ? parseOnshapeUrl(s.final) : null;
      const known: Record<string, KnownVersion> = {};
      for (const v of bom) {
        const ref = v.systemId === s.id && link ? bomModelRef(v.onshapeRef, link.did) : null;
        if (ref?.wvm === "v") known[ref.wvmid] = { label: versionLabel(v), at: v.at!.toISOString(), mv: v.onshapeRef?.mv ?? null };
      }
      for (const c of cad) if (c.systemId === s.id) known[c.vid!] = { label: c.label, at: c.at.toISOString(), mv: c.mv };
      const n = newest.get(s.id);
      return {
        id: s.id,
        name: s.name,
        final: tabOf(s.final),
        studio: s.finalKind === "partstudio",
        basepart: tabOf(s.basepart),
        branch: branchOf(robot.kind, link),
        newest: n ? { versionId: n.versionId, label: n.label, at: n.at.toISOString() } : null,
        known,
      };
    }),
  };
}

// What OrbitParts' last Design check says about the whole robot: its weight and what overlaps between two systems. It
// ran on OrbitParts' own 3D model (each system at its newest CAD), so `old` says when that has moved since.
export async function loadRobotNow(robotId: string): Promise<RobotNumbersNow | null> {
  const [numbers, [check], ignores] = await Promise.all([
    loadRobotNumbers(robotId),
    db.select({ results: designChecks.results }).from(designChecks).where(and(eq(designChecks.robotId, robotId), eq(designChecks.model, "final"))).orderBy(desc(designChecks.createdAt)).limit(1),
    db.select({ pair: designCheckIgnores.pair }).from(designCheckIgnores).where(eq(designCheckIgnores.robotId, robotId)),
  ]);
  if (!numbers) return null;
  const nameOf = new Map(numbers.systems.map((s) => [s.id, s.name]));
  const systemsOf = new Map<string, string[]>();
  for (const p of check?.results.weight.parts ?? []) {
    const name = p.systemId ? nameOf.get(p.systemId) : null;
    if (name) systemsOf.set(p.key, [...new Set([...(systemsOf.get(p.key) ?? []), name])]);
  }
  return {
    check: numbers.check ? { at: numbers.check.at, old: numbers.check.moved } : null,
    kg: numbers.totalKg,
    limitKg: numbers.limits.weightKg ?? null,
    overlaps: check ? overlapsBetween(check.results.clashes, systemsOf, new Set(ignores.map((i) => i.pair))) : [],
  };
}
