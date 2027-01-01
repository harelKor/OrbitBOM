import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { reviewCounts } from "@/lib/data/cadReview";
import { wiringWeight } from "@/lib/data/wiring";
import { builtSig, modelSources } from "@/lib/model/build";
import { partKey } from "@/lib/model/assembly";
import { aiAuthor } from "@/lib/reviews/claude";
import { kgOf, overLimits, type RobotNumbers } from "@/lib/reviews/integration";
import type { CommentStatus } from "@/lib/reviews/status";
import type { FrozenRef } from "@/lib/reviews/tree";
import { SAME_SHAPE } from "@/lib/versions/detect";
import { versionLabel } from "@/lib/versions/label";

const { cadUpdates, designChecks, members, partWeights, parts, reviewComments, robots, robotVersions, systems, systemVersions } = schema;

// What the app knows about a robot's CAD right now, in one place (Harel, 2026-12-29): the Integration
// board on the CAD page shows all of it, the Release window the lines its ticks are about. Reads the
// database only, never Onshape.

export async function loadRobotNumbers(robotId: string): Promise<RobotNumbers | null> {
  const [robot] = await db.select({ limits: robots.checkLimits }).from(robots).where(eq(robots.id, robotId));
  if (!robot) return null;
  const [rows, cad, bom, comments, [check], versions, sources, sig, wiring] = await Promise.all([
    db.select({ id: systems.id, name: systems.name, url: systems.assemblyUrl }).from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.name)),
    db
      .selectDistinctOn([cadUpdates.systemId], { systemId: cadUpdates.systemId, at: cadUpdates.createdAt, label: cadUpdates.label, by: members.name })
      .from(cadUpdates)
      .innerJoin(systems, eq(systems.id, cadUpdates.systemId))
      .leftJoin(members, eq(members.id, cadUpdates.memberId))
      .where(and(eq(systems.robotId, robotId), eq(cadUpdates.model, "final")))
      .orderBy(cadUpdates.systemId, desc(cadUpdates.createdAt)),
    // Not the versions a check commits by itself, where no part changed: nobody updated anything there.
    db
      .selectDistinctOn([systemVersions.systemId], { systemId: systemVersions.systemId, at: systemVersions.committedAt, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, by: members.name })
      .from(systemVersions)
      .innerJoin(systems, eq(systems.id, systemVersions.systemId))
      .leftJoin(members, eq(members.id, systemVersions.committedBy))
      .where(and(eq(systems.robotId, robotId), eq(systemVersions.state, "committed"), isNotNull(systemVersions.committedAt), or(isNull(systemVersions.name), ne(systemVersions.name, SAME_SHAPE))))
      .orderBy(systemVersions.systemId, desc(systemVersions.committedAt)),
    reviewCounts(robotId),
    db
      .select({
        at: designChecks.createdAt,
        by: members.name,
        sig: designChecks.sig,
        // Only the totals: a run is a few hundred kB.
        totalG: sql<number | null>`(${designChecks.results} -> 'weight' ->> 'totalG')::float8`,
        bySystem: sql<{ systemId: string | null; g: number }[] | null>`${designChecks.results} -> 'weight' -> 'bySystem'`,
        size: sql<{ lengthMm: number; widthMm: number; heightMm: number; perimeterMm: number } | null>`case when jsonb_typeof(${designChecks.results} -> 'envelope') = 'object' then (${designChecks.results} -> 'envelope') - 'hull' - 'out' end`,
      })
      .from(designChecks)
      .leftJoin(members, eq(members.id, designChecks.ranBy))
      .where(and(eq(designChecks.robotId, robotId), eq(designChecks.model, "final")))
      .orderBy(desc(designChecks.createdAt))
      .limit(1),
    // The newest version and the newest saved integration.
    db
      .selectDistinctOn([sql`${robotVersions.numbers} is null`], { id: robotVersions.id, seq: robotVersions.seq, name: robotVersions.name, at: robotVersions.createdAt, by: members.name, systems: robotVersions.systems, numbers: robotVersions.numbers })
      .from(robotVersions)
      .leftJoin(members, eq(members.id, robotVersions.memberId))
      .where(eq(robotVersions.robotId, robotId))
      .orderBy(sql`${robotVersions.numbers} is null`, desc(robotVersions.seq)),
    modelSources(robotId),
    builtSig(robotId),
    wiringWeight(robotId),
  ]);
  const cadOf = new Map(cad.map((c) => [c.systemId, c]));
  const bomOf = new Map(bom.map((v) => [v.systemId, v]));
  const refOf = new Map<string, FrozenRef>();
  for (const s of sources) if (s.wvm === "v" || s.wvm === "m") for (const id of s.group.systemIds) refOf.set(id, { wvm: s.wvm, wvmid: s.wvmid });
  const grams = new Map((check?.bySystem ?? []).map((s) => [s.systemId, s.g]));
  const updatedOf = (id: string) => {
    const c = cadOf.get(id);
    const v = bomOf.get(id);
    if (c && (!v || c.at >= v.at!)) return { at: c.at.toISOString(), by: c.by, label: c.label };
    return v ? { at: v.at!.toISOString(), by: v.by, label: versionLabel(v) } : null;
  };
  const newest = versions.reduce<(typeof versions)[number] | null>((a, v) => (!a || v.seq > a.seq ? v : a), null);
  const last = versions.find((v) => v.numbers) ?? null;
  const base = last ?? newest;
  const { weightKg, perimeterMm, heightMm } = robot.limits;
  return {
    systems: rows.map((s) => {
      const g = grams.get(s.id);
      return {
        id: s.id,
        name: s.name,
        linked: !!s.url,
        ref: refOf.get(s.id) ?? null,
        updated: updatedOf(s.id),
        kg: g == null ? null : kgOf(g),
        budgetKg: robot.limits.budgets?.[s.id] ?? null,
        leftOut: !!robot.limits.exclude?.includes(s.id),
        open: comments[s.id]?.open ?? 0,
        toCheck: comments[s.id]?.done ?? 0,
      };
    }),
    robotOpen: comments.robot?.open ?? 0,
    totalKg: check?.totalG == null ? null : kgOf(check.totalG + (wiring?.totalG ?? 0)),
    wiringKg: wiring && kgOf(wiring.totalG),
    limits: { weightKg, perimeterMm, heightMm },
    // Old too when a system had an Update CAD since, whose 3D may still be on its way into the model.
    check: check ? { at: check.at.toISOString(), by: check.by, moved: check.sig !== sig || cad.some((c) => c.at > check.at), size: check.size } : null,
    last: last && { id: last.id, name: last.name, at: last.at.toISOString(), by: last.by, numbers: last.numbers! },
    base: base && { id: base.id, name: base.name, at: base.at.toISOString(), entries: base.systems.flatMap((s) => (s.ref ? [{ owner: s.systemId, ref: s.ref }] : [])) },
    next: (newest?.seq ?? 0) + 1,
  };
}

export type ReleaseComment = { id: string; body: string; partName: string | null; author: string | null; at: string; state: CommentStatus };
// What the Release window shows beside its ticks for one system (Harel, 2026-12-29). `robot`: null on a
// project or a prototype, which have no whole-robot lines.
export type ReleaseNumbers = {
  robotId: string;
  comments: ReleaseComment[]; // not done yet, newest first
  noMaterial: number; // parts weighed as a guess: no material here or in Onshape, no weight typed
  robot: (Pick<RobotNumbers, "check" | "totalKg" | "wiringKg" | "limits" | "last"> & { over: { weight: boolean; size: boolean }; updated: RobotNumbers["systems"][number]["updated"] }) | null;
};

export async function loadReleaseNumbers(systemId: string, robotId: string, wholeRobot: boolean): Promise<ReleaseNumbers> {
  const [comments, blank, robot] = await Promise.all([
    db
      .select({ id: reviewComments.id, body: reviewComments.body, partName: reviewComments.partName, author: members.name, aiName: reviewComments.aiName, at: reviewComments.createdAt, state: reviewComments.state })
      .from(reviewComments)
      .leftJoin(members, eq(members.id, reviewComments.authorId))
      .where(and(eq(reviewComments.systemId, systemId), ne(reviewComments.state, "done")))
      .orderBy(desc(reviewComments.createdAt)),
    db
      .select({ did: parts.sourceDid, eid: parts.sourceEid, pid: parts.onshapePartId })
      .from(parts)
      .where(
        and(
          eq(parts.systemId, systemId),
          isNull(parts.removedFromCadAt),
          isNull(parts.spareOf),
          sql`coalesce(btrim(${parts.material}), '') = ''`,
          sql`coalesce(btrim(${parts.geometry} ->> 'onshapeMaterial'), '') = ''`,
        ),
      ),
    wholeRobot ? loadRobotNumbers(robotId) : null,
  ]);
  const keys = blank.map((p) => (p.did && p.eid && p.pid ? partKey(p.did, p.eid, p.pid) : ""));
  const typed = keys.length ? new Set((await db.select({ key: partWeights.key }).from(partWeights).where(inArray(partWeights.key, [...new Set(keys)]))).map((w) => w.key)) : null;
  return {
    robotId,
    comments: comments.map(({ aiName, ...c }) => ({ ...c, author: aiName ? aiAuthor(aiName).name : c.author, at: c.at.toISOString() })),
    noMaterial: keys.filter((k) => !typed?.has(k)).length,
    robot: robot && {
      check: robot.check,
      totalKg: robot.totalKg,
      wiringKg: robot.wiringKg,
      limits: robot.limits,
      last: robot.last,
      over: overLimits(robot),
      updated: robot.systems.find((s) => s.id === systemId)?.updated ?? null,
    },
  };
}
