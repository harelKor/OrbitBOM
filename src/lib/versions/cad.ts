import "server-only";
import { bomModelRef } from "@/lib/model/build";
import { randomUUID } from "node:crypto";
import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { adoptGroupPlan, forgetSystemPlan, planGroupNow, runJobs, type GroupPlan, type ModelOwner } from "@/lib/model/build";
import { logCalls, onshapeClient, OnshapeError } from "@/lib/onshape/client";
import { cachedPayloads, keepPayload } from "@/lib/onshape/studioRevs";
import { parseOnshapeUrl, type OnshapeRef } from "@/lib/onshape/url";
import { comparePlans, movedChanges, settleCandidates, sortChanges, type CadChange } from "./cadDiff";
import { addKeptVersion, keptDocVersions, nextVersionName, readBranchVersions } from "./docVersions";
import { branchOf, newestOf } from "./branches";
import { heldParts } from "./history";
import { centreShift, movedParts, type Shift, type Together } from "./moves";
import { followIds } from "./sameParts";
import { shapeFingerprints, shapeKey, sigsKey } from "./shape";
import { rekeyIgnored } from "@/lib/check/rekeyIgnored";
import { rekeyComments } from "@/lib/reviews/rekeyComments";
import { saveSnapshot } from "@/lib/model/snapshotStore";

const { cadUpdates, onshapeCache, robots, systems, systemVersions } = schema;

// Update CAD (a system's Final) and Update Basepart (a system's or the robot's own Basepart) in
// the Onshape panel (Harel, 2026-11-11, 2026-11-13). First a check: the model as it is now in
// Onshape, pinned to the workspace's microversion, compared with what the 3D model has; the
// Commit window lists the parts added, removed and changed. Commit then makes that state the
// model's: a new Onshape version when "Create version" is ticked, else a sub-version "V12 v1" of
// the newest Onshape version; and a node of that model's version tree. Calls: the microversion,
// the definition or parts list, the Part Studio revisions (2–4), 1 mass-properties read per
// changed Part Studio, and the changed Part Studios' meshes for the previews, which the rebuild
// then reuses. Commit: +1 for a stale version list, +1 for a new version.

export type CadDraft = {
  id: string;
  kind: ModelKind;
  owner: ModelOwner;
  robotId: string;
  workspace: { did: string; eid?: string; wvmid: string; baseUrl: string };
  microversion: string;
  plan: GroupPlan;
  changes: CadChange[]; // the parts that only moved last
  together?: Together; // everything moved as one
  ids?: Record<string, string>; // parts Onshape gave another id, their old key to the new one (sameParts.ts)
  shifts?: Record<string, Shift>; // parts that moved inside their Part Studio (metres)
  at: string;
};

export const draftKey = (kind: ModelKind, owner: ModelOwner) => `cad-draft:${kind}:${"systemId" in owner ? owner.systemId : `robot:${owner.robotId}`}`;
const FRESH_MS = 2 * 60_000;

// The owner's robot and the workspace link of its model.
export async function ownerLink(kind: ModelKind, owner: ModelOwner): Promise<{ robotId: string; link: OnshapeRef | null }> {
  if ("systemId" in owner) {
    const [s] = await db.select({ robotId: systems.robotId, final: systems.assemblyUrl, basepart: systems.basepartUrl }).from(systems).where(eq(systems.id, owner.systemId));
    if (!s) throw new OnshapeError("System not found.");
    const url = kind === "final" ? s.final : s.basepart;
    return { robotId: s.robotId, link: url ? parseOnshapeUrl(url) : null };
  }
  const [r] = await db.select({ url: robots.basepartUrl }).from(robots).where(eq(robots.id, owner.robotId));
  if (!r) throw new OnshapeError("Robot not found.");
  return { robotId: owner.robotId, link: r.url ? parseOnshapeUrl(r.url) : null };
}

const isFrozen = (path: string) => /^d\/[^/]+\/[vm]\//.test(path);

export async function checkModelUpdate(kind: ModelKind, owner: ModelOwner, memberId: string): Promise<CadDraft & { calls: number }> {
  const { robotId, link } = await ownerLink(kind, owner);
  if (!link?.eid) throw new OnshapeError(kind === "final" ? "This system has no Onshape assembly URL." : "No Basepart is linked here.");
  // Update CAD is a member's own: it may use the day's reserve (config/onshapeBudget.ts).
  const client = onshapeClient(memberId, link.baseUrl, { priority: true, flow: kind === "final" ? "check-cad" : "check-basepart" });
  try {
    const { plan, old: kept3d, microversion } = await planGroupNow(client, robotId, kind, owner, link);
    const { old, ids } = kept3d ? followIds(kept3d, plan) : { old: null, ids: new Map<string, string>() };
    const { changes, candidates } = comparePlans(old, plan);

    // Parts whose Part Studio file changed: same shape (another part of it moved) or not.
    const partIdOf = (k: string) => k.slice(k.lastIndexOf(":") + 1);
    const group = (list: { path: string; k: string }[]) => {
      const m = new Map<string, string[]>();
      for (const { path, k } of list) m.set(path, [...(m.get(path) ?? []), partIdOf(k)]);
      return m;
    };
    const afterSigs = await shapeFingerprints(client, group(candidates.map((c) => ({ path: c.after.path, k: c.k }))));
    const frozenBefore = candidates.filter((c) => isFrozen(c.before.path));
    const beforeSigs = await shapeFingerprints(client, group(frozenBefore.map((c) => ({ path: c.before.path, k: c.was }))));
    // A workspace read before can't be read again: what was kept under its revision, if anything.
    const kept = await cachedPayloads<Record<string, string>>(candidates.flatMap((c) => (!isFrozen(c.before.path) && c.before.state ? [sigsKey(c.before.state)] : [])));
    const sigOf = (sigs: Record<string, string>, k: string) => {
      const [did, eid, partId] = k.split(":");
      return sigs[shapeKey(did, eid, partId)];
    };
    const sigs = { before: {} as Record<string, string>, after: {} as Record<string, string> };
    for (const c of candidates) {
      const a = sigOf(afterSigs, c.k);
      const b = isFrozen(c.before.path) ? sigOf(beforeSigs, c.was) : c.before.state ? kept.get(sigsKey(c.before.state))?.[partIdOf(c.was)] : undefined;
      if (a) sigs.after[c.k] = a;
      if (b) sigs.before[c.k] = b;
    }
    const all = sortChanges([...changes, ...settleCandidates(old, plan, candidates, sigs)]);

    // Parts of the same shape that sit somewhere else now (Harel, 2026-12-31): moved in the assembly,
    // or inside their Part Studio, which the kept mass properties tell. No Onshape calls.
    const studios = await cachedPayloads<Record<string, string>>(candidates.flatMap((c) => [c.before.state, c.after.state].flatMap((s) => (s ? [sigsKey(s)] : []))));
    const listed = new Set(all.map((c) => c.key));
    const shifts: Record<string, Shift> = {};
    for (const { k, was, before, after } of candidates) {
      // A configured Part Studio's kept answer is of its default configuration.
      if (listed.has(k) || !before.state || !after.state || before.configuration || after.configuration) continue;
      const d = centreShift(studios.get(sigsKey(before.state)), studios.get(sigsKey(after.state)), partIdOf(was), partIdOf(k));
      if (d) shifts[k] = d;
    }
    const { moved, together } = movedParts(old?.placements ?? [], plan.placements, listed, shifts);

    // The new Part Studio files the previews show (the rebuild after the commit reuses them).
    const needed = new Set(all.flatMap((c) => (c.after ? [c.after.file] : [])));
    const jobs = plan.jobs.filter((j) => needed.has(j.key) && !j.sketches).map((j) => ({ ...j }));
    if (jobs.length) await runJobs(client, { jobs }, Date.now() + 120_000);

    const draft: CadDraft = {
      id: randomUUID(),
      kind,
      owner,
      robotId,
      workspace: { did: link.did, eid: link.eid, wvmid: link.wvmid, baseUrl: link.baseUrl },
      microversion,
      plan,
      changes: [...all, ...movedChanges(moved, { ...old?.names, ...plan.names })],
      ...(together ? { together } : {}),
      ...(ids.size ? { ids: Object.fromEntries(ids) } : {}),
      ...(Object.keys(shifts).length ? { shifts } : {}),
      at: new Date().toISOString(),
    };
    await keepPayload(draftKey(kind, owner), draft);
    return { ...draft, calls: client.calls };
  } finally {
    logCalls(kind === "final" ? "check-cad" : "check-basepart", client);
  }
}

export type CadCommitResult = { label: string; robotId: string; calls: number };

// Makes the checked state the model's (see above). `draftId`: the check the member reviewed; a
// newer check replaces it.
export async function commitModelUpdate(kind: ModelKind, owner: ModelOwner, draftId: string, memberId: string, { makeVersion, name }: { makeVersion: boolean; name?: string }): Promise<CadCommitResult> {
  const key = draftKey(kind, owner);
  // Claimed before anything else, so a double click or two members committing the same check make
  // one version, not two (audit 2026-12-20 Q4): only the commit whose delete returns the draft goes on.
  const [claimed] = await db
    .delete(onshapeCache)
    .where(and(eq(onshapeCache.key, key), sql`${onshapeCache.payload}->>'id' = ${draftId}`))
    .returning({ payload: onshapeCache.payload });
  if (!claimed) throw new OnshapeError("This check was already committed or replaced. Check again.");
  const draft = claimed.payload as CadDraft;
  // Until the change is made (Onshape's version, or the sub-version row), a failure puts the draft
  // back so the member can press Commit again; a newer check stored meanwhile wins.
  let made = false;
  try {
    return await commitDraft(draft, kind, owner, memberId, { makeVersion, name }, () => (made = true));
  } catch (err) {
    if (!made) await db.insert(onshapeCache).values({ key, payload: draft }).onConflictDoNothing();
    throw err;
  }
}

async function commitDraft(draft: CadDraft, kind: ModelKind, owner: ModelOwner, memberId: string, { makeVersion, name }: { makeVersion: boolean; name?: string }, onMade: () => void): Promise<CadCommitResult> {
  const { did, wvmid, baseUrl } = draft.workspace;
  const client = onshapeClient(memberId, baseUrl, { priority: true, flow: kind === "final" ? "commit-cad" : "commit-basepart" });
  const ownerCols = "systemId" in owner ? { systemId: owner.systemId } : { robotId: owner.robotId };
  // Robot A / Robot B: the Final's versions are named and counted on the robot's own branch
  // (plan/onshape-branches.md). The Basepart isn't branched.
  const [robot] = kind === "final" ? await db.select({ kind: robots.kind }).from(robots).where(eq(robots.id, draft.robotId)) : [];
  const branch = branchOf(robot?.kind, { wvm: "w", wvmid });
  try {
    let kept = await keptDocVersions(did, branch);
    const { versions, prefix } = makeVersion || !kept || Date.now() - kept.at.getTime() > FRESH_MS ? await readBranchVersions(client, did, branch) : kept;
    let label: string;
    let pin: { wvm: "v" | "m"; wvmid: string };
    if (makeVersion) {
      const typed = name?.trim().slice(0, 120);
      const wanted = typed || nextVersionName(versions, prefix);
      const made = await client.json<{ id: string; name?: string; createdAt?: string; creator?: { name?: string } }>(`documents/d/${did}/versions`, {
        method: "POST",
        body: JSON.stringify({ documentId: did, workspaceId: wvmid, name: wanted, microversionId: draft.microversion }),
      });
      onMade();
      label = made.name ?? wanted;
      await addKeptVersion(did, { ...made, name: label }, wvmid);
      await db.insert(cadUpdates).values({ ...ownerCols, model: kind, did, microversion: draft.microversion, onshapeVersionId: made.id, label, memberId });
      pin = { wvm: "v", wvmid: made.id };
    } else {
      kept = await keptDocVersions(did, branch);
      const parent = newestOf(kept?.versions ?? []);
      if (!parent) throw new OnshapeError("This document has no Onshape version yet: tick Create version for the first one.");
      // Counted and written under one lock per model, so two sub-versions never both get "V12 v1".
      label = await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`cad-sub:${draftKey(kind, owner)}`}))`);
        const [{ n }] = await tx
          .select({ n: count() })
          .from(cadUpdates)
          .where(and(ownerWhere(owner), eq(cadUpdates.model, kind), eq(cadUpdates.parentVersionId, parent.id), isNull(cadUpdates.onshapeVersionId)));
        const sub = `${parent.name} v${n + 1}`;
        await tx.insert(cadUpdates).values({ ...ownerCols, model: kind, did, microversion: draft.microversion, parentVersionId: parent.id, label: sub, memberId });
        return sub;
      });
      onMade();
      pin = { wvm: "m", wvmid: draft.microversion };
    }
    await pinModel(kind, owner, pin);
    await adoptGroupPlan(draft.robotId, kind, owner, draft.plan);
    // Comments and overlaps marked fine are on the CAD page's parts, so they follow here, not at the next Update BOM.
    const ids = new Map(Object.entries(draft.ids ?? {}));
    if (ids.size && kind === "final" && "systemId" in owner)
      await db.transaction(async (tx) => {
        await rekeyComments(tx, owner.systemId, ids);
        await rekeyIgnored(tx, draft.robotId, ids);
      });
    // This state's model, for the version tree: under its microversion and its new version.
    if (draft.workspace.eid) {
      const src = { did, eid: draft.workspace.eid, wvm: "m", wvmid: draft.microversion };
      await saveSnapshot(draft.robotId, kind, src, draft.plan);
      if (pin.wvm === "v") await saveSnapshot(draft.robotId, kind, src, draft.plan, pin);
    }
    return { label, robotId: draft.robotId, calls: client.calls };
  } finally {
    logCalls(kind === "final" ? "commit-cad" : "commit-basepart", client);
  }
}

const ownerWhere = (owner: ModelOwner) => ("systemId" in owner ? eq(cadUpdates.systemId, owner.systemId) : and(eq(cadUpdates.robotId, owner.robotId), isNull(cadUpdates.systemId)));

async function pinModel(kind: ModelKind, owner: ModelOwner, ref: { wvm: "v" | "m"; wvmid: string }) {
  if ("systemId" in owner) {
    await db
      .update(systems)
      .set(kind === "final" ? { modelRef: ref } : { basepartModelRef: ref })
      .where(eq(systems.id, owner.systemId));
  } else await db.update(robots).set({ basepartModelRef: ref }).where(eq(robots.id, owner.robotId));
}

// Update BOM with "Update 3D views" ticked: the 3D moves to the state the BOM version was read
// at (its Onshape version, or the microversion the check read). A database write only; the
// rebuild that follows reads only this system's assembly. Returns the robot to rebuild.
export async function pinModelToVersion(systemId: string, versionId: string): Promise<string | null> {
  const [row] = await db
    .select({ ref: systemVersions.onshapeRef, url: systems.assemblyUrl, robotId: systems.robotId })
    .from(systemVersions)
    .innerJoin(systems, eq(systems.id, systemVersions.systemId))
    .where(eq(systemVersions.id, versionId));
  const asm = row?.url ? parseOnshapeUrl(row.url) : null;
  if (!row || !asm || !row.ref) return row?.robotId ?? null;
  const modelRef = bomModelRef(row.ref, asm.did);
  if (modelRef) await pinModel("final", { systemId }, modelRef);
  return row.robotId;
}

// Rebuild 3D model, after Update system found the BOM up to date (Harel, 2026-11-18): parts that were
// only moved, or new mates, change no part, so there is no new version, and the model went on being
// read where the version was. It's read at the state that check read instead (`VersionRef.model`). Not
// while an update waits for its Commit, on an older version, or with parts held back by a Revert: the
// parts there aren't these. Returns the robot to rebuild.
export async function rebuildAtLastCheck(systemId: string): Promise<string | null> {
  await db.transaction(async (tx) => {
    const [sys] = await tx.select().from(systems).where(eq(systems.id, systemId)).for("update");
    const asm = sys?.assemblyUrl ? parseOnshapeUrl(sys.assemblyUrl) : null;
    if (!sys?.currentVersionId || !asm) return;
    const versions = await tx
      .select({ id: systemVersions.id, state: systemVersions.state, ref: systemVersions.onshapeRef })
      .from(systemVersions)
      .where(eq(systemVersions.systemId, systemId))
      .orderBy(desc(systemVersions.seq));
    const latest = versions.find((v) => v.state === "committed");
    if (versions.some((v) => v.state === "draft") || latest?.id !== sys.currentVersionId || (await heldParts(tx, systemId)).size) return;
    const ref = latest.ref;
    if (!ref || ref.did !== asm.did || !bomModelRef(ref, asm.did)) return;
    const vid = sys.followVersions ? sys.followedVersionId : null;
    const mv = sys.followVersions || asm.wvm !== "w" ? null : (sys.docMicroversions[asm.did] ?? null);
    if (!vid && !mv) return;
    const { model: before, ...own } = ref;
    const here = vid ? vid === ref.vid : mv === ref.mv;
    const model = here ? undefined : vid ? { wvm: "v" as const, wvmid: vid } : { wvm: "m" as const, wvmid: mv! };
    if (model?.wvmid === before?.wvmid) return;
    await tx.update(systemVersions).set({ onshapeRef: model ? { ...own, model } : own }).where(eq(systemVersions.id, latest.id));
  });
  return forgetSystemPlan(systemId);
}

// Where a BOM version's 3D model is read (build.ts).
export { bomModelRef };

// A model's updates for its version tree: sub-versions (no Onshape version of their own) and when
// the first update was made (the Basepart tree starts there).
export async function listCadUpdates(owner: ModelOwner, kind: ModelKind) {
  const rows = await db
    .select({ id: cadUpdates.id, did: cadUpdates.did, mv: cadUpdates.microversion, parentVid: cadUpdates.parentVersionId, version: cadUpdates.onshapeVersionId, label: cadUpdates.label, at: cadUpdates.createdAt, by: schema.members.name })
    .from(cadUpdates)
    .leftJoin(schema.members, eq(schema.members.id, cadUpdates.memberId))
    .where(and(ownerWhere(owner), eq(cadUpdates.model, kind)));
  // A sub-version is drawn at its microversion, in its document (`did`: the caller checks it's the model's).
  const subs = rows.filter((r) => !r.version).map(({ id, did, mv, parentVid, label, at, by }) => ({ id, did, parentVid, label, at: at.toISOString(), by, ref: { wvm: "m" as const, wvmid: mv } }));
  const first = rows.reduce<Date | null>((a, r) => (!a || r.at < a ? r.at : a), null);
  return { subs, first: first?.toISOString() ?? null };
}
