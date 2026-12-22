import "server-only";
import { and, asc, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, assemblyTicks, members, parts, systems, type StepCamera } from "@/db/schema";
import { partKey } from "@/lib/model/assembly";
import { thumbKey } from "@/lib/onshape/thumbnails";
import { imageUrl } from "@/lib/storage/r2";

// Everything the Assembly page shows (plan/assembly-guides.md): the robot's systems, its parts with
// the sub-assembly the team put each in, the sub-assemblies in the team's order, and the steps
// (the robot's own column too) with their ticks. Database only, no Onshape.
// `key`: the part's 3D model key, or `id:<part id>` for a part that isn't placed in the model
// (a COTS card added by hand): it still joins a step's parts list, just not its 3D.
export type AssemblyPart = { key: string; id: string; systemId: string; name: string; number: string | null; qty: number; sub: string | null; cots: boolean; thumbUrl: string | null };
export type AssemblyStep = {
  id: string;
  systemId: string | null; // null: the robot's own column
  subCode: string | null;
  position: number;
  kind: "step" | "sub" | "system";
  subRef: string | null;
  systemRef: string | null; // kind "system": the system it stands for
  title: string;
  body: string;
  critical: boolean;
  partKeys: string[];
  stepRefs: string[]; // earlier steps of the same column brought in whole
  camera: StepCamera | null;
  imageKey: string | null;
  imageUrl: string | null;
  tick: { by: string | null; at: string } | null;
};
export type AssemblyData = {
  systems: { id: string; name: string }[];
  parts: AssemblyPart[];
  subs: AssemblySub[]; // per system, in the team's order
  // What each sub-assembly holds: parts and single copies ("<key>#<copy>", src/lib/assembly/copies.ts).
  // Left out (sandbox, tests): from the parts' `sub`.
  subItems?: { systemId: string; item: string; code: string }[];
  steps: AssemblyStep[];
};
export type AssemblySub = { systemId: string; code: string; name: string };

// A part's key on the Assembly page (steps and sub-assemblies keep parts by it).
export const assemblyKey = (r: { id: string; did: string | null; eid: string | null; pid: string | null }) => (r.did && r.eid && r.pid ? partKey(r.did, r.eid, r.pid) : `id:${r.id}`);

// The keys of a system's parts that are in the BOM now.
export async function systemPartKeys(systemId: string): Promise<Set<string>> {
  const rows = await db
    .select({ id: parts.id, did: parts.sourceDid, eid: parts.sourceEid, pid: parts.onshapePartId })
    .from(parts)
    .where(and(eq(parts.systemId, systemId), isNull(parts.removedFromCadAt)));
  return new Set(rows.map(assemblyKey));
}

export async function loadAssembly(robotId: string): Promise<AssemblyData> {
  const sysRows = await db.select({ id: systems.id, name: systems.name }).from(systems).where(eq(systems.robotId, robotId)).orderBy(asc(systems.name));
  const ids = sysRows.map((s) => s.id);
  if (!ids.length) return { systems: [], parts: [], subs: [], subItems: [], steps: [] };
  const [partRows, subRows, memberRows, stepRows] = await Promise.all([
    db
      .select({
        id: parts.id,
        systemId: parts.systemId,
        did: parts.sourceDid,
        eid: parts.sourceEid,
        pid: parts.onshapePartId,
        displayName: parts.displayName,
        onshapeName: parts.onshapeName,
        partNumber: parts.partNumber,
        quantity: parts.quantity,
        classification: parts.classification,
        thumbnailRev: parts.thumbnailRev,
      })
      .from(parts)
      .where(and(inArray(parts.systemId, ids), isNull(parts.removedFromCadAt))),
    db.select().from(assemblySubs).where(inArray(assemblySubs.systemId, ids)).orderBy(asc(assemblySubs.position), asc(assemblySubs.code)),
    db.select().from(assemblySubParts).where(inArray(assemblySubParts.systemId, ids)),
    db
      .select({ step: assemblySteps, tickAt: assemblyTicks.doneAt, tickBy: members.name })
      .from(assemblySteps)
      .leftJoin(assemblyTicks, eq(assemblyTicks.stepId, assemblySteps.id))
      .leftJoin(members, eq(members.id, assemblyTicks.memberId))
      .where(or(inArray(assemblySteps.systemId, ids), eq(assemblySteps.robotId, robotId)))
      .orderBy(asc(assemblySteps.position), asc(assemblySteps.createdAt)),
  ]);
  // A membership counts only while its sub-assembly is there.
  const codes = new Set(subRows.map((r) => `${r.systemId}|${r.code}`));
  const held = memberRows.filter((r) => codes.has(`${r.systemId}|${r.code}`));
  // `sub`: the sub-assembly holding the whole part (single copies are in subItems).
  const subOf = new Map(held.map((r) => [`${r.systemId}|${r.partKey}`, r.code]));
  // Thumbnail links are signed locally (no network), so every part gets one.
  const partsOut: AssemblyPart[] = (
    await Promise.all(
      partRows.map(async (r) => {
        if (!r.systemId) return null;
        const name = r.displayName ?? r.onshapeName ?? "Unnamed part";
        const key = assemblyKey(r);
        const thumbUrl = r.thumbnailRev ? await imageUrl(thumbKey(r.id, r.thumbnailRev)) : null;
        return { key, id: r.id, systemId: r.systemId, name, number: r.partNumber, qty: r.quantity, sub: subOf.get(`${r.systemId}|${key}`) ?? null, cots: r.classification === "cots", thumbUrl };
      }),
    )
  ).filter((p): p is AssemblyPart => !!p);
  const steps = await Promise.all(
    stepRows.map(async ({ step: s, tickAt, tickBy }) => ({
      id: s.id,
      systemId: s.systemId,
      subCode: s.subCode,
      position: s.position,
      kind: s.kind,
      subRef: s.subRef,
      systemRef: s.systemRef,
      title: s.title,
      body: s.body,
      critical: s.critical,
      partKeys: s.partKeys,
      stepRefs: s.stepRefs,
      camera: s.camera,
      imageKey: s.imageKey,
      imageUrl: s.imageKey ? await imageUrl(s.imageKey) : null,
      tick: tickAt ? { by: tickBy, at: tickAt.toISOString() } : null,
    })),
  );
  return {
    systems: sysRows,
    parts: partsOut,
    subs: subRows.map((r) => ({ systemId: r.systemId, code: r.code, name: r.name })),
    subItems: held.map((r) => ({ systemId: r.systemId, item: r.partKey, code: r.code })),
    steps,
  };
}
