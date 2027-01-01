import "server-only";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { flattenAssembly, partKey, type AssemblyDefinition } from "@/lib/model/assembly";
import type { OnshapeClient } from "@/lib/onshape/client";
import { bomModelRef } from "@/lib/model/build";
import { parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { deriveOf, idsOf, withMore, type Features } from "@/lib/panel/links";
import { keptDocVersions } from "@/lib/versions/docVersions";
import { versionLabel } from "@/lib/versions/label";
import { MAX_INSERT_FEATURES, MAX_INSERT_PARTS, derivedFeature, groupParts, type InsertGroup, type InsertPart } from "./insertPlan";

// Insert from the Onshape panel (Harel, 2026-11-21, like FRCDesignLib): parts go into the open
// Part Studio as one Derived feature per source Part Studio and version (Harel's choice), or into
// the open assembly as one instance each, always at an Onshape version, never a workspace, so no
// system references another's live design (no cyclic references). Every call goes through the
// member's own onshapeClient and counts against the budget.

export type InsertTarget = OnshapeRef & { eid: string; kind: "partstudio" | "assembly" };
export type InsertMeta = { label: string; featureName: string; systemId?: string | null; systemVersionId?: string | null; itemId?: string | null; model?: ModelKind | null; memberId: string };
export type InsertResult = { inserted: number; skipped: string[] };

// The parts behind model keys (did:eid:partId) of a system shown at one Onshape version of its
// own document: parts of that document are at that version; parts from linked documents at the
// version the assembly holds them at, read from the assembly at that version (1 call, only when
// some part is from another document). Configured parts are skipped: not supported yet.
export async function resolveSystemParts(client: OnshapeClient, source: { did: string; eid: string; kind: "assembly" | "partstudio" }, versionId: string, keys: string[]): Promise<{ parts: InsertPart[]; skipped: string[] }> {
  const parts: InsertPart[] = [];
  const skipped: string[] = [];
  const foreign: string[] = [];
  for (const k of new Set(keys)) {
    const [did, eid, partId] = k.split(":");
    if (!did || !eid || !partId) continue;
    if (did === source.did) parts.push({ did, eid, partId, versionId });
    else if (source.kind === "assembly") foreign.push(k);
  }
  if (foreign.length) {
    const def = await client.json<AssemblyDefinition>(`assemblies/d/${source.did}/v/${versionId}/e/${source.eid}?includeMateFeatures=false&includeMateConnectors=false&includeNonSolids=false`);
    const at = new Map<string, { version?: string; configuration?: string }>();
    for (const p of flattenAssembly(def)) at.set(partKey(p.studio.did, p.studio.eid, p.partId), p.studio);
    for (const k of foreign) {
      const s = at.get(k);
      const [did, eid, partId] = k.split(":");
      if (s?.configuration) skipped.push(`${partId}: configured parts aren't supported yet`);
      else if (!s?.version) skipped.push(`${partId}: not found at a version in this version of the assembly`);
      else parts.push({ did, eid, partId, versionId: s.version });
    }
  }
  return { parts, skipped };
}

// The element's microversion at a version: the Derived feature's reference names it.
export async function elementMicroversion(client: OnshapeClient, did: string, vid: string, eid: string): Promise<string> {
  const els = await client.json<{ id: string; microversionId?: string }[]>(`documents/d/${did}/v/${vid}/elements?elementId=${eid}`);
  const mv = els.find((e) => e.id === eid)?.microversionId;
  if (!mv) throw new Error("Onshape didn't give that Part Studio's state at this version.");
  return mv;
}

type AssemblyInstances = { rootAssembly?: { instances?: { id: string }[] } };
const instanceIds = async (client: OnshapeClient, t: InsertTarget) =>
  new Set(((await client.json<AssemblyInstances>(`assemblies/d/${t.did}/w/${t.wvmid}/e/${t.eid}?includeMateFeatures=false&includeMateConnectors=false&includeNonSolids=false`)).rootAssembly?.instances ?? []).map((i) => i.id));

export async function insertParts(client: OnshapeClient, target: InsertTarget, parts: InsertPart[], meta: InsertMeta): Promise<InsertResult> {
  if (target.wvm !== "w") throw new Error("Open the document's workspace (not a version) to insert into it.");
  const skipped: string[] = [];
  // Onshape references other documents only at versions; parts of this same document are
  // already here.
  const usable = parts.filter((p) => {
    if (p.did !== target.did) return true;
    skipped.push(`${p.partId}: it's in this same document`);
    return false;
  });
  const groups = groupParts(usable);
  if (target.kind === "assembly" && usable.length > MAX_INSERT_PARTS) throw new Error(`Insert at most ${MAX_INSERT_PARTS} parts into an assembly at a time (each is an Onshape call); this was ${usable.length}.`);
  if (target.kind === "partstudio" && groups.length > MAX_INSERT_FEATURES) throw new Error(`Insert from at most ${MAX_INSERT_FEATURES} Part Studios at a time; this was ${groups.length}.`);
  const base = { targetDid: target.did, targetWid: target.wvmid, targetEid: target.eid, targetKind: target.kind, label: meta.label, systemId: meta.systemId ?? null, systemVersionId: meta.systemVersionId ?? null, itemId: meta.itemId ?? null, model: meta.model ?? null, memberId: meta.memberId };
  let inserted = 0;
  if (target.kind === "partstudio") {
    const path = `partstudios/d/${target.did}/w/${target.wvmid}/e/${target.eid}/features`;
    const here = await client.json<Features>(path);
    for (const g of groups) {
      // Onshape fails a second Derive of the same tab and version in one Part Studio, and its parts are gone (tried
      // 2027-01-01): what's there already takes the new parts too.
      const had = deriveOf(here, target.did, { did: g.did, eid: g.eid, vid: g.versionId });
      if (had) {
        const fresh = g.partIds.filter((id) => !idsOf(had).includes(id));
        if (fresh.length < g.partIds.length) skipped.push(`${g.partIds.length - fresh.length} already in this Part Studio`);
        if (!fresh.length) continue;
        await client.json(`${path}/featureid/${encodeURIComponent(had.featureId)}`, { method: "POST", body: JSON.stringify({ btType: "BTFeatureDefinitionCall-1406", feature: withMore(had, { ids: fresh }), serializationVersion: here.serializationVersion, sourceMicroversion: here.sourceMicroversion }) });
        const { onshapeInserts: t } = schema;
        const rows = await db.select().from(t).where(and(eq(t.targetDid, target.did), eq(t.targetEid, target.eid), eq(t.versionId, g.versionId)));
        // An item of the shelf keeps a line of its own; a system's parts join its line.
        const row = meta.itemId ? undefined : rows.find((r) => r.createdIds[0] === had.featureId && r.systemId === base.systemId && !r.itemId);
        if (row) await db.update(t).set({ partIds: [...row.partIds, ...fresh], updatedAt: new Date() }).where(eq(t.id, row.id));
        else await db.insert(t).values({ ...base, createdIds: [had.featureId], sourceDid: g.did, sourceEid: g.eid, partIds: fresh, versionId: g.versionId });
        inserted += fresh.length;
        continue;
      }
      const mv = await elementMicroversion(client, g.did, g.versionId, g.eid);
      const made = await client.json<{ feature?: { featureId?: string } }>(`partstudios/d/${target.did}/w/${target.wvmid}/e/${target.eid}/features`, { method: "POST", body: JSON.stringify(derivedFeature(meta.featureName, { ...g, microversion: mv })) });
      const fid = made.feature?.featureId;
      if (!fid) throw new Error("Onshape didn't add the Derived feature.");
      await db.insert(schema.onshapeInserts).values({ ...base, createdIds: [fid], sourceDid: g.did, sourceEid: g.eid, partIds: g.partIds, versionId: g.versionId });
      inserted += g.partIds.length;
    }
    return { inserted, skipped };
  }
  // An assembly: one instance per part. Onshape's answer doesn't name the new instance, so the
  // instance ids are read before and after (2 calls for the whole insert).
  const before = await instanceIds(client, target);
  const sent: { g: InsertGroup; partId: string }[] = [];
  try {
    for (const g of groups)
      for (const partId of g.partIds) {
        await client.raw(`assemblies/d/${target.did}/w/${target.wvmid}/e/${target.eid}/instances`, {
          method: "POST",
          body: JSON.stringify({ documentId: g.did, elementId: g.eid, versionId: g.versionId, partId, isAssembly: false, isWholePartStudio: false, includePartTypes: ["PARTS"] }),
        });
        sent.push({ g, partId });
        inserted++;
      }
  } finally {
    // Recorded even when a call failed midway (budget, 429), so "Inserted here" shows what went
    // in (ONS-1). Onshape adds new instances at the end, in the order they were inserted.
    if (sent.length) {
      const added = await instanceIds(client, target)
        .then((ids) => [...ids].filter((id) => !before.has(id)))
        .catch(() => [] as string[]);
      let at = 0;
      for (const g of groups) {
        const partIds = sent.filter((s) => s.g === g).map((s) => s.partId);
        if (!partIds.length) continue;
        await db.insert(schema.onshapeInserts).values({ ...base, createdIds: added.slice(at, at + partIds.length), sourceDid: g.did, sourceEid: g.eid, partIds, versionId: g.versionId });
        at += partIds.length;
      }
    }
  }
  return { inserted, skipped };
}

// A version's name and day for the message: the CAD update's, else the kept version list's.
export async function versionName(did: string, versionId: string): Promise<{ name: string; cadUpdate: Date | null } | null> {
  const [cu] = await db
    .select({ label: schema.cadUpdates.label, at: schema.cadUpdates.createdAt })
    .from(schema.cadUpdates)
    .where(and(eq(schema.cadUpdates.did, did), eq(schema.cadUpdates.onshapeVersionId, versionId)))
    .orderBy(desc(schema.cadUpdates.createdAt))
    .limit(1);
  if (cu) return { name: cu.label, cadUpdate: cu.at };
  const kept = (await keptDocVersions(did))?.versions.find((v) => v.id === versionId);
  return kept ? { name: kept.name, cadUpdate: null } : null;
}


// Update on a Derived feature: the tab's references to this Part Studio move from the version it stands on to `g`'s.
// Writing another version into the feature itself lost 26 of a real system's 33 parts (tried 2027-01-01): Onshape finds
// them again only when it moves the reference itself.
// The feature's name says the version, so it's written after, on the feature as Onshape has it then.
export async function updateDerived(client: OnshapeClient, target: { did: string; wid: string; eid: string }, featureId: string, name: string, from: string, g: InsertGroup) {
  const ref = (versionId: string) => ({ documentId: g.did, versionId, elementId: g.eid });
  await client.raw(`elements/d/${target.did}/w/${target.wid}/e/${target.eid}/updatereferences`, { method: "POST", body: JSON.stringify({ referenceUpdates: [{ fromReference: ref(from), toReference: ref(g.versionId) }] }) });
  type Feature = { featureId: string; name: string; parameters?: { namespace?: string }[] };
  const features = `partstudios/d/${target.did}/w/${target.wid}/e/${target.eid}/features`;
  const now = await client.json<{ features?: Feature[]; serializationVersion?: string; sourceMicroversion?: string }>(`${features}?featureId=${encodeURIComponent(featureId)}`);
  const feature = now.features?.find((f) => f.featureId === featureId);
  if (!feature) throw new Error("That Derived feature isn't in this tab any more.");
  // Onshape says nothing when there was nothing to move: somebody had moved it already (the Links page, or by hand).
  if (!feature.parameters?.some((p) => p.namespace?.includes(`::v${g.versionId}::`))) throw new Error("It stands on another version than OrbitParts put it on. Update it in Tools → Links.");
  if (feature.name === name) return;
  await client.json(`${features}/featureid/${encodeURIComponent(featureId)}`, { method: "POST", body: JSON.stringify({ btType: "BTFeatureDefinitionCall-1406", feature: { ...feature, name }, serializationVersion: now.serializationVersion, sourceMicroversion: now.sourceMicroversion }) });
}

// Where Insert takes a system's parts from. `bom`: its BOM version, not a CAD update.
export type NewestVersion = { versionId: string; label: string; at: Date; bom: boolean };

// The systems' newest CAD-updated Onshape version each (only CAD updates that made a version). A
// system whose BOM was updated and its CAD never was: its current BOM version (Harel, 2026-12-24), and
// so is one whose BOM was updated after its CAD, at a newer state.
export async function newestCadVersionsOf(where: { robotId: string } | { systemIds: string[] }, model: ModelKind) {
  const { cadUpdates, systems, systemVersions } = schema;
  const out = new Map<string, NewestVersion>();
  if ("systemIds" in where && !where.systemIds.length) return out;
  const scope = "robotId" in where ? eq(systems.robotId, where.robotId) : inArray(systems.id, where.systemIds);
  const rows = await db
    .selectDistinctOn([cadUpdates.systemId], { systemId: cadUpdates.systemId, versionId: cadUpdates.onshapeVersionId, label: cadUpdates.label, at: cadUpdates.createdAt })
    .from(cadUpdates)
    .innerJoin(systems, eq(systems.id, cadUpdates.systemId))
    .where(and(scope, eq(cadUpdates.model, model), isNotNull(cadUpdates.onshapeVersionId)))
    .orderBy(cadUpdates.systemId, desc(cadUpdates.createdAt));
  for (const r of rows) out.set(r.systemId!, { versionId: r.versionId!, label: r.label, at: r.at, bom: false });
  if (model !== "final") return out;
  const bom = await db
    .select({ id: systems.id, url: systems.assemblyUrl, seq: systemVersions.seq, ref: systemVersions.onshapeRef, at: systemVersions.committedAt })
    .from(systems)
    .innerJoin(systemVersions, eq(systemVersions.id, systems.currentVersionId))
    .where(and(scope, sql`not exists (select 1 from ${cadUpdates} where ${cadUpdates.systemId} = ${systems.id} and ${cadUpdates.model} = 'final' and (${cadUpdates.createdAt} >= ${systemVersions.committedAt} or ${cadUpdates.microversion} = ${systemVersions.onshapeRef}->>'mv'))`));
  for (const s of bom) {
    const asm = s.url ? parseOnshapeUrl(s.url) : null;
    const ref = asm ? bomModelRef(s.ref, asm.did) : null;
    // Read at a microversion: Onshape has no version to insert from.
    if (ref?.wvm === "v" && s.at) out.set(s.id, { versionId: ref.wvmid, label: versionLabel({ seq: s.seq, onshapeRef: s.ref }), at: s.at, bom: true });
  }
  return out;
}

export type InsertedRow = { id: string; label: string; parts: number; kind: "partstudio" | "assembly"; at: string; newer: string | null; fromShelf: boolean };

// "Inserted here": what went into this tab, newest first, with each system insert's newer CAD update.
export async function insertedHere(did: string, eid: string): Promise<InsertedRow[]> {
  const { onshapeInserts } = schema;
  const rows = await db.select().from(onshapeInserts).where(and(eq(onshapeInserts.targetDid, did), eq(onshapeInserts.targetEid, eid))).orderBy(desc(onshapeInserts.createdAt));
  const ids = (model: ModelKind) => [...new Set(rows.flatMap((r) => (r.systemId && (r.model ?? "final") === model ? [r.systemId] : [])))];
  const [final, basepart] = await Promise.all([newestCadVersionsOf({ systemIds: ids("final") }, "final"), newestCadVersionsOf({ systemIds: ids("basepart") }, "basepart")]);
  return rows.map((r) => {
    const n = r.systemId ? (r.model === "basepart" ? basepart : final).get(r.systemId) : undefined;
    return { id: r.id, label: r.label, parts: r.partIds.length, kind: r.targetKind, at: r.updatedAt.toISOString(), newer: n && r.systemVersionId && n.versionId !== r.systemVersionId ? n.label : null, fromShelf: !!r.itemId };
  });
}
