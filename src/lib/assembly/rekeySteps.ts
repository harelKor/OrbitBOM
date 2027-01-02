import "server-only";
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { db } from "@/db";
import { assemblySteps, assemblySubParts, parts, systems } from "@/db/schema";
import { partKey } from "@/lib/model/assembly";
import { rekeyGuide, rekeyItem, rekeyItems } from "./rekey";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// What of `moved` a place that holds parts of every system may follow: a key another system's part still has (a bolt from
// a shared document) stays as it is there.
export async function freeKeys(tx: Tx, robotId: string, systemId: string, moved: ReadonlyMap<string, string>): Promise<Map<string, string>> {
  const others = await tx
    .select({ did: parts.sourceDid, eid: parts.sourceEid, pid: parts.onshapePartId })
    .from(parts)
    .innerJoin(systems, eq(systems.id, parts.systemId))
    .where(and(eq(systems.robotId, robotId), ne(systems.id, systemId), isNull(parts.removedFromCadAt), isNull(parts.spareOf), inArray(sql`${parts.sourceDid} || ':' || ${parts.sourceEid} || ':' || ${parts.onshapePartId}`, [...moved.keys()])));
  const shared = new Set(others.map((o) => partKey(o.did!, o.eid!, o.pid!)));
  return new Map([...moved].filter(([was]) => !shared.has(was)));
}

// A system's steps and sub-assemblies follow its parts to their new Onshape keys (rekey.ts), in the
// transaction that moves the parts.
export async function rekeySteps(tx: Tx, systemId: string, moved: ReadonlyMap<string, string>) {
  if (!moved.size) return;
  const [sys] = await tx.select({ robotId: systems.robotId }).from(systems).where(eq(systems.id, systemId));
  if (!sys) return;
  const free = await freeKeys(tx, sys.robotId, systemId, moved); // the robot's own column takes parts from any system

  const steps = await tx
    .select({ id: assemblySteps.id, systemId: assemblySteps.systemId, partKeys: assemblySteps.partKeys, guide: assemblySteps.guide, nextGuide: assemblySteps.nextGuide, drawnOf: assemblySteps.drawnOf })
    .from(assemblySteps)
    .where(or(eq(assemblySteps.systemId, systemId), and(isNull(assemblySteps.systemId), eq(assemblySteps.robotId, sys.robotId))))
    .orderBy(asc(assemblySteps.id))
    .for("no key update"); // a tick going in at the same time only needs the step to be there
  for (const s of steps) {
    const to = s.systemId ? moved : free;
    const partKeys = rekeyItems(s.partKeys, to);
    const guide = s.guide && rekeyGuide(s.guide, to);
    const nextGuide = s.nextGuide && rekeyGuide(s.nextGuide, to);
    const drawnOf = s.drawnOf && Object.fromEntries(Object.entries(s.drawnOf).map(([item, was]) => [rekeyItem(item, to), was]));
    if (JSON.stringify([partKeys, guide, nextGuide, drawnOf]) === JSON.stringify([s.partKeys, s.guide, s.nextGuide, s.drawnOf])) continue;
    // updatedAt: an editor open on the old keys must not save them back.
    await tx.update(assemblySteps).set({ partKeys, guide, nextGuide, drawnOf, updatedAt: new Date() }).where(eq(assemblySteps.id, s.id));
  }

  // Out first, then in: two parts that swapped ids would meet on one key otherwise.
  const held = await tx.select().from(assemblySubParts).where(eq(assemblySubParts.systemId, systemId)).for("update");
  const moving = held.filter((r) => rekeyItem(r.partKey, moved) !== r.partKey);
  if (!moving.length) return;
  await tx.delete(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId), inArray(assemblySubParts.partKey, moving.map((r) => r.partKey))));
  // One row a key: two parts can have become one.
  const rows = [...new Map(moving.map((r) => [rekeyItem(r.partKey, moved), { ...r, partKey: rekeyItem(r.partKey, moved) }])).values()];
  await tx.insert(assemblySubParts).values(rows).onConflictDoUpdate({ target: [assemblySubParts.systemId, assemblySubParts.partKey], set: { code: sql`excluded.code` } });
}
