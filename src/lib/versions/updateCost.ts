import "server-only";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { MEMBER_DAILY_CALLS, YEARLY_CALLS } from "@/config/onshapeBudget";
import { comparePlans } from "./cadDiff";
import { parseBom } from "@/lib/onshape/bom";
import { logCalls, onshapeClient, OnshapeError, teamUsage } from "@/lib/onshape/client";
import { studioPath } from "@/lib/onshape/parts";
import { keepPeek } from "@/lib/onshape/peek";
import { cachedPayloads, contextKey, parseStudioPath } from "@/lib/onshape/studioRevs";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { keptGroupPlan, peekGroupNow, type ModelOwner } from "@/lib/model/build";
import { objectExists, storageConfigured } from "@/lib/storage/r2";
import { branchOf } from "./branches";
import { ownerLink } from "./cad";
import { bomPathOf, bomPeekKey, readBom, fingerprintStudios, newestVersion, pinnedOf, versionsToName } from "./detect";
import { pendingFingerprints } from "./shape";
import { bomCheckCost, exactWhy, modelCheckCost, type UpdateCost } from "./updateCostMath";

const { onshapeTokens, parts, robots, systems, systemVersions } = schema;

// The update popup (Harel, 2026-12-19): what an Update will spend, before it runs. Free (no
// Onshape call) by default, from what's stored (updateCostMath.ts); `exact` reads from Onshape what
// the check reads first (the current state, the BOM or assembly, the Part Studio lists), keeps it
// for the check (peek.ts, element lists under their microversion), and counts exactly which Part
// Studios changed and what is still to read.

// Calls left today for an Update (it may use the day's reserve: config/onshapeBudget.ts).
async function callsLeft(memberId: string): Promise<UpdateCost["left"]> {
  const today = new Date().toISOString().slice(0, 10);
  const [usage, [token]] = await Promise.all([
    teamUsage(),
    db.select({ calls: onshapeTokens.callsToday, day: onshapeTokens.callsDay }).from(onshapeTokens).where(eq(onshapeTokens.memberId, memberId)),
  ]);
  const team = Math.max(0, Math.min(usage.cap + usage.reserve - usage.today, YEARLY_CALLS - usage.year));
  return { team, member: Math.max(0, MEMBER_DAILY_CALLS - (token?.day === today ? token.calls : 0)) };
}

const studioOf = (path: string) => {
  const p = parseStudioPath(path);
  return p ? { context: p.context, studio: `${p.context.did}/${p.eid}` } : null;
};

// ---------- Update BOM ----------

export async function bomUpdateCost(systemId: string, memberId: string, exact: boolean): Promise<UpdateCost> {
  const [system] = await db
    .select({ url: systems.assemblyUrl, finalKind: systems.finalKind, follows: systems.followVersions, robotId: systems.robotId, seenMvs: systems.docMicroversions, followedVersionId: systems.followedVersionId })
    .from(systems)
    .where(eq(systems.id, systemId));
  if (!system) throw new OnshapeError("System not found.");
  const linked = system.url ? parseOnshapeUrl(system.url) : null;
  if (!linked?.eid) throw new OnshapeError("This system has no Onshape assembly URL.");
  const [[robot], existing, left] = await Promise.all([
    db.select({ kind: robots.kind }).from(robots).where(eq(robots.id, system.robotId)),
    db
      .select({
        isManual: parts.isManual,
        removedFromCadAt: parts.removedFromCadAt,
        dismissedAt: parts.dismissedAt,
        shapeSig: parts.shapeSig,
        sourceDid: parts.sourceDid,
        sourceWvm: parts.sourceWvm,
        sourceWid: parts.sourceWid,
        sourceEid: parts.sourceEid,
        onshapePartId: parts.onshapePartId,
        onshapeName: parts.onshapeName,
      })
      .from(parts)
      .where(eq(parts.systemId, systemId)),
    callsLeft(memberId),
  ]);
  const branch = system.follows ? branchOf(robot?.kind, linked) : null;

  // What's stored: the committed parts' Part Studios and where they're read.
  const studios = new Set<string>();
  const workspaces = new Set<string>();
  const linkedDocs = new Set<string>();
  for (const p of existing) {
    if (p.isManual || p.removedFromCadAt) continue;
    const path = studioPath(p);
    const s = path ? studioOf(path) : null;
    if (!s) continue;
    studios.add(s.studio);
    if (s.context.wvm === "w") workspaces.add(contextKey(s.context));
    else linkedDocs.add(s.context.did);
  }
  const free = bomCheckCost({ follows: system.follows, fixed: linked.wvm !== "w", branched: !!branch, studios: studios.size, workspaceContexts: workspaces.size, linkedDocs: linkedDocs.size, studio: system.finalKind === "partstudio" });
  if (!exact) return { ...free, exact: false, left };

  // Exact: the check's first steps, kept for it.
  const client = onshapeClient(memberId, linked.baseUrl, { priority: true });
  try {
    const followed = system.follows ? await newestVersion(client, linked.did, branch) : null;
    if (system.follows && !followed) throw new OnshapeError("Make a version of the assembly's document in Onshape first: this system follows its versions.");
    const ref = followed ? { ...linked, wvm: "v" as const, wvmid: followed.id } : linked;
    const microversion = ref.wvm === "w" ? (await client.json<{ microversion: string }>(`documents/d/${ref.did}/w/${ref.wvmid}/currentmicroversion`)).microversion : null;
    const [draft] = await db
      .select({ ref: systemVersions.onshapeRef })
      .from(systemVersions)
      .where(and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "draft")));
    const seen = followed
      ? system.followedVersionId === followed.id || draft?.ref?.vid === followed.id
      : ref.wvm !== "w" || system.seenMvs[ref.did] === microversion || draft?.ref?.mv === microversion;
    const studio = system.finalKind === "partstudio";
    const bom = await readBom(client, ref, studio);
    keepPeek(bomPeekKey(bomPathOf(ref, studio), microversion), bom);
    const rows = parseBom(bom).rows;
    const { fresh, old } = fingerprintStudios(rows, existing);
    const masses = (await pendingFingerprints(client, fresh, pinnedOf(ref, microversion))) + (await pendingFingerprints(client, old));
    const toName = versionsToName(existing, rows);
    const kept = await cachedPayloads(toName.map((id) => `version-name:${id}`));
    const names = toName.filter((id) => !kept.has(`version-name:${id}`)).length;
    // The check: the current state again (the BOM and Part Studio lists come from here), then a
    // shape read per changed Part Studio, and a name per newly used version if it finds changes.
    const low = (followed || microversion ? 1 : 0) + masses;
    const nothing = seen && masses === 0;
    return {
      low,
      high: low + names,
      exact: true,
      changed: masses,
      nothing,
      why: [...exactWhy(masses, studios.size || null, nothing), ...(names ? [`+${names} to name the newer Onshape ${names === 1 ? "version" : "versions"} it uses, if it finds changes`] : [])],
      then: free.then,
      spent: client.calls,
      left: await callsLeft(memberId),
    };
  } finally {
    logCalls("update-cost-bom", client);
  }
}

// ---------- Update CAD / Update Basepart ----------

export async function modelUpdateCost(kind: ModelKind, owner: ModelOwner, memberId: string, exact: boolean): Promise<UpdateCost> {
  const { robotId, link } = await ownerLink(kind, owner);
  if (!link?.eid) throw new OnshapeError(kind === "final" ? "This system has no Onshape assembly URL." : "No Basepart is linked here.");
  if (link.wvm !== "w") throw new OnshapeError("This is linked to a fixed Onshape version, so it can't move. Link its workspace to update it.");
  const [{ source, plan }, left] = await Promise.all([keptGroupPlan(robotId, kind, owner), callsLeft(memberId)]);
  const what = kind === "basepart" ? "Basepart" : "system";
  // The robot's own Basepart once systems have theirs: only its Geometry sketches are rebuilt.
  if (!source || source.did !== link.did || source.eid !== link.eid) {
    return { low: 1, high: 8, exact: false, why: ["Rebuilds the Basepart 3D: its current state, its definition and the Part Studio files not kept yet"], then: "", left };
  }
  const jobs = (plan?.jobs ?? []).filter((j) => !j.sketches);
  const studios = new Set<string>();
  const linkedDocs = new Set<string>();
  for (const j of jobs) {
    const s = studioOf(j.path);
    if (!s) continue;
    studios.add(s.studio);
    if (s.context.did !== link.did) linkedDocs.add(s.context.did);
  }
  const free = modelCheckCost({ assembly: source.kind === "assembly", studios: plan ? studios.size : null, joints: plan?.mates?.joints.length ?? 0, linkedDocs: linkedDocs.size, what });
  if (!exact) return { ...free, exact: false, left };

  const client = onshapeClient(memberId, link.baseUrl, { priority: true });
  try {
    const now = await peekGroupNow(client, robotId, kind, owner, link);
    const { changes, candidates } = comparePlans(now.old, now.plan);
    const group = (list: { path: string; k: string }[]) => {
      const m = new Map<string, string[]>();
      for (const { path, k } of list) m.set(path, [...(m.get(path) ?? []), k.slice(k.lastIndexOf(":") + 1)]);
      return m;
    };
    const frozenBefore = candidates.filter((c) => /^d\/[^/]+\/[vm]\//.test(c.before.path));
    const masses =
      (await pendingFingerprints(client, group(candidates.map((c) => ({ path: c.after.path, k: c.k }))))) +
      (await pendingFingerprints(client, group(frozenBefore.map((c) => ({ path: c.before.path, k: c.k })))));
    // The 3D files the previews need: certainly the added and recounted parts', maybe the ones
    // whose Part Studio changed (only if their shape did). A file already in R2 costs nothing; one
    // whose colours aren't kept may cost its parts list.
    const jobOf = new Map(now.plan.jobs.map((j) => [j.key, j]));
    const definite = new Set(changes.flatMap((c) => (c.after ? [c.after.file] : [])));
    const maybe = new Set(candidates.map((c) => c.after.key).filter((k) => !definite.has(k)));
    const missing = async (keys: Set<string>) => {
      const out = [];
      for (const key of keys) {
        const job = jobOf.get(key);
        if (job && !job.sketches && !(storageConfigured() && (await objectExists(key)))) out.push(job);
      }
      return out;
    };
    const [sure, perhaps] = await Promise.all([missing(definite), missing(maybe)]);
    const listKeys = [...sure, ...perhaps].flatMap((j) => (j.state ? [`parts-list:${j.state}${j.configuration ? `:${j.configuration}` : ""}`] : []));
    const lists = await cachedPayloads(listKeys);
    const colours = [...sure, ...perhaps].filter((j) => !j.state || !lists.has(`parts-list:${j.state}${j.configuration ? `:${j.configuration}` : ""}`)).length;
    const changedStudios = new Set([...changes.flatMap((c) => (c.after ? [c.after.file] : c.before ? [c.before.file] : [])), ...candidates.map((c) => c.after.key)]).size;
    const nothing = !changes.length && !candidates.length;
    const low = 1 + masses + sure.length;
    return {
      low,
      high: low + perhaps.length + colours,
      exact: true,
      changed: changedStudios,
      nothing,
      why: exactWhy(changedStudios, studios.size || null, nothing),
      then: free.then,
      spent: client.calls,
      left: await callsLeft(memberId),
    };
  } finally {
    logCalls(kind === "final" ? "update-cost-cad" : "update-cost-basepart", client);
  }
}
