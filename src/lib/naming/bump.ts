import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hasProgress } from "@/lib/status";
import { letterBump } from "./bumpRule";

// Robot A's letter bumps (plan/part-naming.md §3, Harel 2026-12-19): after Robot A's Update BOM
// commits (and each day with the keep-alive, so Robot B parts made later are caught too), every
// named Robot A part whose Robot B copy was made gets a suggestion (Harel, 2026-12-21: changed
// shape or not): the next letter, waiting in To Review like the other suggestions (✓ applies it, ✕ drops it and isn't
// asked again for that shape). Database only, no Onshape calls: the shapes are the fingerprints
// the BOM checks already keep.

const { parts, systems, robots, partReviews } = schema;

export const BUMP_REASON = "Robot B's copy is made";

// `systemId`: just that system's parts (after its commit); else every Robot A robot's.
export async function suggestLetterBumps({ systemId }: { systemId?: string } = {}): Promise<number> {
  const aRobots = systemId
    ? await db.select({ id: robots.id, year: robots.year }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(and(eq(systems.id, systemId), eq(robots.kind, "robot_a")))
    : await db.select({ id: robots.id, year: robots.year }).from(robots).where(eq(robots.kind, "robot_a"));
  let made = 0;
  for (const robot of aRobots) {
    const bRobots = await db.select({ id: robots.id }).from(robots).where(and(eq(robots.kind, "robot_b"), eq(robots.year, robot.year)));
    if (!bRobots.length) continue;
    const cols = {
      id: parts.id,
      displayName: parts.displayName,
      onshapeName: parts.onshapeName,
      shapeSig: parts.shapeSig,
      bumpDeclinedSig: parts.bumpDeclinedSig,
      fabFinishedAt: parts.fabFinishedAt,
      process1: parts.process1,
      doneProcess1: parts.doneProcess1,
      addedProcesses: parts.addedProcesses,
    };
    const own = and(eq(parts.isManual, false), isNull(parts.spareOf), ne(parts.classification, "cots"));
    const [aParts, bParts] = await Promise.all([
      db
        .select(cols)
        .from(parts)
        .innerJoin(systems, eq(systems.id, parts.systemId))
        .where(and(eq(systems.robotId, robot.id), own, isNull(parts.removedFromCadAt), systemId ? eq(systems.id, systemId) : undefined)),
      db
        .select(cols)
        .from(parts)
        .innerJoin(systems, eq(systems.id, parts.systemId))
        .where(and(inArray(systems.robotId, bRobots.map((r) => r.id)), own)),
    ]);
    const asBump = (p: (typeof aParts)[number]) => ({ id: p.id, name: p.displayName ?? p.onshapeName, shapeSig: p.shapeSig, bumpDeclinedSig: p.bumpDeclinedSig, made: !!p.fabFinishedAt || hasProgress(p) });
    const twins = bParts.map(asBump);
    const bumps = aParts.flatMap((p) => {
      const to = letterBump(asBump(p), twins);
      return to ? [{ id: p.id, to }] : [];
    });
    if (!bumps.length) continue;
    // One waiting suggestion per part: a part already waiting for this name is left as it is.
    const waiting = await db.select({ partId: partReviews.partId, pending: partReviews.pending }).from(partReviews).where(inArray(partReviews.partId, bumps.map((b) => b.id)));
    const asked = new Map(waiting.map((w) => [w.partId, w.pending.displayName]));
    const batchId = randomUUID();
    for (const b of bumps) {
      if (asked.get(b.id) === b.to) continue;
      const pending = { displayName: b.to };
      await db
        .insert(partReviews)
        .values({ partId: b.id, source: "rule", reason: BUMP_REASON, changes: {}, pending, batchId })
        .onConflictDoUpdate({ target: partReviews.partId, set: { pending: sql`${partReviews.pending} || ${JSON.stringify(pending)}::jsonb` } });
      made++;
    }
  }
  return made;
}
