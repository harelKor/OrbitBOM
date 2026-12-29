import "server-only";
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, parts, systems } from "@/db/schema";
import { assemblyKey } from "@/lib/data/assembly";
import { robotModel } from "@/lib/model/build";
import { baseCode } from "@/lib/naming/code";
import { readQaLines, writeQaLines } from "@/lib/parts/qaCopy";
import { matchTwinParts } from "@/lib/parts/twins";
import { listMyRobots } from "@/lib/projectAccess";
import { pairOf, twinSystems } from "@/lib/robotPair";
import { bomKeys } from "./bomKeys";
import { withCopies } from "./copies";
import { checkedSteps, countGuide, itemMapper, mapGuide, matchParts, placedCopies, type SourceStep } from "./copyGuide";
import { StepError } from "./steps";
import { trashedSubCodes } from "./subs";

// Copying the guide of a season's Robot B to its Robot A, or the other way round (Harel, 2026-12-29): from
// the one that has the steps to the one that has none. The mapping is copyGuide.ts.

// The other robot of the pair and which system there is which here; null when this robot has none.
async function pairFor(robotId: string) {
  const robots = await listMyRobots();
  const id = pairOf(robots, robotId)?.ids.find((x) => x !== robotId);
  const [me, other] = [robotId, id].map((x) => robots.find((r) => r.id === x));
  return me && !me.locked && other ? { me, other, systems: twinSystems(other.systems, me.systems) } : null;
}

const ofRobots = (robotIds: string[]) => or(inArray(assemblySteps.robotId, robotIds), inArray(systems.robotId, robotIds));

// What can be copied into each empty place of this robot's guide: by system id, and "robot" for its own
// column. `robot`: the other robot's name.
export type GuideOffer = { robot: string; steps: number; subs: number };
export async function guideOffers(robotId: string): Promise<Record<string, GuideOffer>> {
  const pair = await pairFor(robotId);
  if (!pair) return {};
  const rows = await db
    .select({ systemId: assemblySteps.systemId, robotId: assemblySteps.robotId, subCode: assemblySteps.subCode, kind: assemblySteps.kind, subRef: assemblySteps.subRef, systemRef: assemblySteps.systemRef, draft: assemblySteps.draft, of: systems.robotId })
    .from(assemblySteps)
    .leftJoin(systems, eq(systems.id, assemblySteps.systemId))
    .where(ofRobots([robotId, pair.other.id]));
  const written = new Set(rows.filter((r) => (r.of ?? r.robotId) === robotId).map((r) => r.systemId));
  const theirs = checkedSteps(rows.filter((r) => (r.of ?? r.robotId) === pair.other.id));
  const out: Record<string, GuideOffer> = {};
  for (const [from, to] of pair.systems) {
    const steps = theirs.filter((s) => s.systemId === from);
    if (steps.length && !written.has(to)) out[to] = { robot: pair.other.name, ...countGuide(steps) };
  }
  // The robot's own steps stand for its systems: only when each of those is on this robot too.
  const own = theirs.filter((s) => !s.systemId);
  if (own.length && !written.has(null) && own.every((s) => !s.systemRef || pair.systems.has(s.systemRef))) out.robot = { robot: pair.other.name, ...countGuide(own) };
  return out;
}

const partColumns = {
  id: parts.id,
  systemId: parts.systemId,
  did: parts.sourceDid,
  eid: parts.sourceEid,
  pid: parts.onshapePartId,
  isManual: parts.isManual,
  classification: parts.classification,
  sourceEid: parts.sourceEid,
  onshapePartId: parts.onshapePartId,
  onshapeName: parts.onshapeName,
  displayName: parts.displayName,
  partNumber: parts.partNumber,
  shapeSig: parts.shapeSig,
  removedFromCadAt: parts.removedFromCadAt,
  spareOf: parts.spareOf,
  quantity: parts.quantity,
};

// Everything the other robot's place has goes in as drafts, in one save. `systemId` null: the robot's own column.
export async function copyGuide(robotId: string, memberId: string, systemId: string | null): Promise<{ steps: number; look: number; qa: number }> {
  const pair = await pairFor(robotId);
  const from = pair && systemId ? ([...pair.systems].find(([, to]) => to === systemId)?.[0] ?? null) : null;
  if (!pair || (systemId && !from)) throw new StepError("There is no other robot to copy from.");
  const { other, systems: twins } = pair;

  const [fromIds, toIds] = systemId ? [[from!], [systemId]] : [other.systems.map((s) => s.id), pair.me.systems.map((s) => s.id)];
  const rows = await db.select(partColumns).from(parts).where(and(inArray(parts.systemId, [...fromIds, ...toIds]), isNull(parts.removedFromCadAt), isNull(parts.spareOf))).orderBy(asc(parts.id));
  const side = (ids: string[]) => rows.filter((r) => ids.includes(r.systemId!));
  const guidePart = (r: (typeof rows)[number]) => {
    const name = r.displayName ?? r.onshapeName ?? "Unnamed part";
    return { key: assemblyKey(r), name, code: baseCode(r.partNumber) ?? baseCode(name), shape: r.shapeSig, cots: r.classification === "cots" };
  };
  const [mine, theirs] = [side(toIds), side(fromIds)];
  const match = matchParts(theirs.map(guidePart), mine.map(guidePart));
  const copiesOn = async (id: string, list: typeof rows, ids: string[]) => {
    const model = await robotModel(id, undefined, "bom").catch(() => null);
    const keyed = model && bomKeys(withCopies(model), list.map((r) => ({ key: assemblyKey(r), systemId: r.systemId!, qty: r.quantity })));
    return placedCopies(keyed, systemId ? new Set(ids) : null);
  };
  const [fromCopies, toCopies] = await Promise.all([copiesOn(other.id, theirs, fromIds), copiesOn(robotId, mine, toIds)]);

  return db.transaction(async (tx) => {
    // The column's own lock (saveStep): two presses, or a step being written, don't meet here.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assembly:${systemId ?? `robot:${robotId}`}:`}))`);
    const here = systemId ? eq(assemblySteps.systemId, systemId) : and(isNull(assemblySteps.systemId), eq(assemblySteps.robotId, robotId));
    if ((await tx.select({ id: assemblySteps.id }).from(assemblySteps).where(here).limit(1)).length) throw new StepError("Steps are written here already. Reload the page.");
    const source = systemId ? eq(assemblySteps.systemId, from!) : and(isNull(assemblySteps.systemId), eq(assemblySteps.robotId, other.id));
    const steps: SourceStep[] = await tx.select().from(assemblySteps).where(source).orderBy(asc(assemblySteps.position), asc(assemblySteps.createdAt));
    const [subs, subParts, codes, trashed] = systemId
      ? [
          await tx.select().from(assemblySubs).where(eq(assemblySubs.systemId, from!)).orderBy(asc(assemblySubs.position), asc(assemblySubs.code)),
          await tx.select().from(assemblySubParts).where(eq(assemblySubParts.systemId, from!)),
          await tx.select({ code: assemblySubs.code }).from(assemblySubs).where(eq(assemblySubs.systemId, systemId)),
          await trashedSubCodes(tx, systemId),
        ]
      : [[], [], [], []];
    const made = mapGuide(
      { steps, subs, subParts },
      {
        systems: twins,
        match,
        item: itemMapper(match, fromCopies, toCopies),
        names: new Map(theirs.map((r) => [assemblyKey(r), guidePart(r).name])),
        taken: [...codes.map((c) => c.code), ...trashed],
        robot: other.name,
        newId: randomUUID,
      },
    );
    if (!made.steps.length) throw new StepError(`${other.name} has no steps here any more. Reload the page.`);
    if (!made.found) throw new StepError(`None of ${other.name}'s parts here are on this robot.`);
    if (made.subs.length) await tx.insert(assemblySubs).values(made.subs);
    if (made.subParts.length)
      await tx
        .insert(assemblySubParts)
        .values(made.subParts)
        .onConflictDoUpdate({ target: [assemblySubParts.systemId, assemblySubParts.partKey], set: { code: sql`excluded.code` } });
    await tx.insert(assemblySteps).values(made.steps.map((s) => ({ ...s, robotId: s.systemId ? null : robotId, createdBy: memberId })));

    // The parts' own QA lines come along, for the parts that stayed as they were.
    let qa = 0;
    if (systemId && mine.length) {
      await tx.select({ id: parts.id }).from(parts).where(inArray(parts.id, mine.map((p) => p.id))).orderBy(asc(parts.id)).for("update");
      qa = await writeQaLines(tx, await readQaLines(tx, matchTwinParts(mine, theirs).unchanged, memberId));
    }
    return { steps: countGuide(made.steps).steps, look: made.look, qa };
  });
}
