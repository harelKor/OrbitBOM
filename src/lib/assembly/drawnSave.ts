import "server-only";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, parts } from "@/db/schema";
import { assemblyKey, type AssemblyData } from "@/lib/data/assembly";
import { robotModel } from "@/lib/model/build";
import { keptBoxes } from "@/lib/model/spread";
import { bomKeys } from "./bomKeys";
import { itemKey, withCopies } from "./copies";
import { changesOf, drawnOf, type Change, type Drawn, type Piece } from "./drawn";

export type StepChange = { name: string; how: Change };

// What CAD changed in each step since its pictures were drawn (drawn.ts), by step id, from the kept 3D model:
// no Onshape calls. A step that has nothing kept to compare with (just written, approved or saved) is kept as
// it is now, but for a caller that only reads (`keep` false). `data`: with its drafts.
export async function stepChanges(robotId: string, data: AssemblyData, keep = true): Promise<Record<string, StepChange[]>> {
  const steps = data.steps.filter((s) => s.kind === "step" && s.partKeys.length && (s.guide?.shots.length || s.camera));
  if (!steps.length) return {};
  const [kept, sigs, loaded] = await Promise.all([
    db.select({ id: assemblySteps.id, was: assemblySteps.drawnOf }).from(assemblySteps).where(inArray(assemblySteps.id, steps.map((s) => s.id))),
    db
      .select({ id: parts.id, did: parts.sourceDid, eid: parts.sourceEid, pid: parts.onshapePartId, sig: parts.shapeSig })
      .from(parts)
      .where(and(inArray(parts.systemId, data.systems.map((s) => s.id)), isNull(parts.removedFromCadAt), isNull(parts.spareOf))),
    robotModel(robotId, undefined, "bom").catch(() => null),
  ]);
  if (!loaded) return {};
  const model = bomKeys(withCopies(loaded), data.parts);
  const wanted = new Set(steps.flatMap((s) => s.partKeys.map(itemKey)));
  const used = model.placements.filter((p) => wanted.has(p.k) && loaded.keys[p.s]);
  const files = [...new Set(used.map((p) => p.s))];
  const boxes = new Map<number, Awaited<ReturnType<typeof keptBoxes>>>();
  for (let i = 0; i < files.length; i += 8) await Promise.all(files.slice(i, i + 8).map(async (s) => boxes.set(s, await keptBoxes(loaded.keys[s]))));
  // A file that couldn't be read now would look like parts that left.
  if ([...boxes.values()].some((b) => !b)) return {};
  const pieces = used.map((p): Piece & { systems: readonly string[] } => ({ k: p.k, o: p.o, t: p.t, box: boxes.get(p.s)?.[p.m ?? p.k.slice(p.k.lastIndexOf(":") + 1)] ?? null, systems: model.groups?.[p.g ?? 0]?.systemIds ?? [] }));
  // Parts that share a key (every length of a screw) can't be told apart by it.
  const sigOf = new Map<string, string | null>();
  for (const r of sigs) sigOf.set(assemblyKey(r), sigOf.has(assemblyKey(r)) ? null : r.sig);

  const was = new Map(kept.map((r) => [r.id, r.was]));
  const now = new Map<string, Drawn>();
  const bySystem = new Map<string | null, typeof pieces>();
  for (const s of steps) {
    const own = bySystem.get(s.systemId) ?? (s.systemId && model.groups?.length ? pieces.filter((p) => p.systems.includes(s.systemId!)) : pieces);
    bySystem.set(s.systemId, own);
    now.set(s.id, drawnOf(s.partKeys, own, (i) => sigOf.get(itemKey(i)) ?? null));
  }
  if (keep) for (const s of steps) if (!was.get(s.id) && Object.keys(now.get(s.id)!).length) await db.update(assemblySteps).set({ drawnOf: now.get(s.id) }).where(and(eq(assemblySteps.id, s.id), isNull(assemblySteps.drawnOf)));

  const name = new Map(data.parts.map((p) => [p.key, p.name]));
  const out: Record<string, StepChange[]> = {};
  for (const systemId of bySystem.keys())
    for (const [id, list] of changesOf(steps.filter((s) => s.systemId === systemId && was.get(s.id)).map((s) => ({ id: s.id, was: was.get(s.id)!, now: now.get(s.id)! }))))
      out[id] = [...new Map(list.map((c) => [`${itemKey(c.item)}:${c.how}`, { name: name.get(itemKey(c.item)) ?? "Part", how: c.how }])).values()];
  return out;
}
