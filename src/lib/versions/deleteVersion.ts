import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { branchRobotLabel } from "@/config/robotKinds";
import { deleteSnapshot, snapKey, type FrozenRef } from "@/lib/model/snapshotStore";
import { parseOnshapeUrl } from "@/lib/onshape/url";
import { branchOf, sharedVersion } from "./branches";
import { keptDocVersions } from "./docVersions";
import { revertSystem, type RevertMove } from "./history";
import { versionLabel } from "./label";
import { harmText, revertHarms } from "./revertGuard";
import { VersionError } from "./commit";

const { cadUpdates, deletedVersions, partVersions, parts, reviewComments, robots, systems, systemVersions } = schema;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Exec = Tx | typeof db;

// Delete version (Harel, 2026-11-17): from OrbitParts only, since Onshape can't delete a version.
// The node goes from the tree with its sub-versions and saved 3D model; its comments fall to the
// version before it (the tree files them by date). Its BOM versions go too: a part state only
// that version had moves to the next version, so part history and Revert stay whole; the version
// the BOM is on is first reverted to the one before it, in the same transaction. The only version
// left can't go. Refused when that revert would take away or recount a part already released, and
// on Robot A / Robot B for a version from before they split, which is in both robots' trees.

export type VersionNode = {
  owner: { systemId: string } | { robotId: string };
  kind: ModelKind;
  did: string | null; // the tree's document, for an Onshape version
  vid: string | null; // its Onshape version
  bomIds: string[];
  subIds: string[]; // sub-versions: the node's own, or the one sub-version being deleted
  ref: FrozenRef | null;
  // The BOM version the member was told the BOM goes back to (previewDelete): the revert happens
  // only when that is still where it goes.
  revertTo?: string | null;
};

export async function deleteVersion(node: VersionNode, memberId: string) {
  const ownerWhere = "systemId" in node.owner ? eq(cadUpdates.systemId, node.owner.systemId) : and(eq(cadUpdates.robotId, node.owner.robotId), isNull(cadUpdates.systemId));
  const systemId = "systemId" in node.owner ? node.owner.systemId : null;
  await refuseShared(node);
  if (node.bomIds.length) {
    if (!systemId || node.kind !== "final") throw new VersionError("Only a system's Final has BOM versions.");
    for (const id of node.bomIds) await deleteBomVersion(systemId, id, memberId, node.bomIds, node.revertTo ?? null);
  }
  if (node.subIds.length) await db.delete(cadUpdates).where(and(ownerWhere, eq(cadUpdates.model, node.kind), inArray(cadUpdates.id, node.subIds)));
  if (node.vid && node.did) {
    // The version's own update and the sub-versions made on it.
    await db.delete(cadUpdates).where(and(ownerWhere, eq(cadUpdates.model, node.kind), eq(cadUpdates.onshapeVersionId, node.vid)));
    await db.delete(cadUpdates).where(and(ownerWhere, eq(cadUpdates.model, node.kind), eq(cadUpdates.parentVersionId, node.vid)));
    await db.insert(deletedVersions).values({ did: node.did, versionId: node.vid, memberId }).onConflictDoNothing();
  }
  if (node.ref) {
    const link = (await modelLink(node))?.link;
    if (link?.eid) await deleteSnapshot(snapKey(node.kind, link, node.ref));
  }
}

// What deleting the node would do, before the member confirms: where the BOM goes back to when
// it's on one of the node's BOM versions. Throws the refusal the delete itself would give.
export async function previewDelete(node: VersionNode, memberId: string): Promise<{ revertsTo: { id: string; label: string } | null }> {
  await refuseShared(node);
  const systemId = "systemId" in node.owner ? node.owner.systemId : null;
  if (!systemId || node.kind !== "final") return { revertsTo: null };
  for (const id of node.bomIds) {
    const plan = await bomPlan(db, systemId, id, node.bomIds);
    if (!plan) continue;
    if (!plan.to) throw new VersionError(ONLY);
    if (!plan.current) continue;
    const to = plan.to;
    // The revert run up to its check and rolled back: the same parts the delete would move.
    await db
      .transaction((tx) =>
        revertSystem(systemId, to.id, memberId, {
          tx,
          check: (moves) => {
            refuseHarm(plan.v, to, moves);
            throw new DryRun();
          },
        }),
      )
      .catch((err) => {
        if (!(err instanceof DryRun)) throw err;
      });
    return { revertsTo: { id: to.id, label: versionLabel(to) } };
  }
  return { revertsTo: null };
}

class DryRun extends Error {}
const ONLY = "This is the system's only BOM version, so it can't be deleted.";

function refuseHarm(on: { seq: number | null; onshapeRef: (typeof systemVersions.$inferSelect)["onshapeRef"] }, to: typeof on, moves: RevertMove[]) {
  const hit = revertHarms(moves);
  if (hit.length) throw new VersionError(harmText(versionLabel(on), versionLabel(to), hit));
}

// The tree's link and the robot's kind, for its 3D snapshot and its branch.
async function modelLink(node: VersionNode) {
  if ("systemId" in node.owner) {
    const [s] = await db.select({ final: systems.assemblyUrl, basepart: systems.basepartUrl, kind: robots.kind }).from(systems).innerJoin(robots, eq(robots.id, systems.robotId)).where(eq(systems.id, node.owner.systemId));
    const url = node.kind === "final" ? s?.final : s?.basepart;
    return url ? { link: parseOnshapeUrl(url), kind: s.kind } : null;
  }
  const [r] = await db.select({ url: robots.basepartUrl, kind: robots.kind }).from(robots).where(eq(robots.id, node.owner.robotId));
  return r?.url ? { link: parseOnshapeUrl(r.url), kind: r.kind } : null;
}

// Robot A and Robot B are branches of one document, and a deleted Onshape version is hidden by
// document: a version from before they split stays, or it would go from the other robot's tree too.
async function refuseShared(node: VersionNode) {
  if (!node.vid || !node.did) return;
  const at = await modelLink(node);
  const branch = at?.link && at.link.did === node.did ? branchOf(at.kind, at.link) : null;
  if (!branch) return;
  const kept = await keptDocVersions(node.did);
  if (kept && sharedVersion(kept.all, kept.workspaces, branch, node.vid)) {
    const other = branchRobotLabel(at!.kind === "robot_a" ? "robot_b" : "robot_a");
    throw new VersionError(`${other} has this version too: it's from before the two robots split, so it can't be deleted here.`);
  }
}

// A BOM version, the ones either side of it, whether the BOM is on it, and where the BOM goes back
// to then: the version before it (else after it) that isn't going in the same delete (`going`).
async function bomPlan(x: Exec, systemId: string, versionId: string, going: string[]) {
  const committed = and(eq(systemVersions.systemId, systemId), eq(systemVersions.state, "committed"));
  const [v] = await x.select().from(systemVersions).where(and(committed, eq(systemVersions.id, versionId)));
  if (!v) return null; // already gone
  const seq = v.seq ?? 0;
  const staying = going.length ? and(committed, notInArray(systemVersions.id, going)) : committed;
  const [[before], [after], [landBefore], [landAfter], [system]] = await Promise.all([
    x.select().from(systemVersions).where(and(committed, lt(systemVersions.seq, seq))).orderBy(desc(systemVersions.seq)).limit(1),
    x.select().from(systemVersions).where(and(committed, gt(systemVersions.seq, seq))).orderBy(asc(systemVersions.seq)).limit(1),
    x.select().from(systemVersions).where(and(staying, lt(systemVersions.seq, seq))).orderBy(desc(systemVersions.seq)).limit(1),
    x.select().from(systemVersions).where(and(staying, gt(systemVersions.seq, seq))).orderBy(asc(systemVersions.seq)).limit(1),
    x.select({ current: systems.currentVersionId }).from(systems).where(eq(systems.id, systemId)),
  ]);
  const current = system?.current ? system.current === versionId : !after; // no pointer: the newest
  return { v, before: before ?? null, after: after ?? null, current, to: landBefore ?? landAfter ?? null };
}

async function deleteBomVersion(systemId: string, versionId: string, memberId: string, going: string[], revertTo: string | null) {
  await db.transaction(async (tx) => {
    await tx.select({ id: systems.id }).from(systems).where(eq(systems.id, systemId)).for("update");
    const plan = await bomPlan(tx, systemId, versionId, going);
    if (!plan) return;
    const { v, before, after, current } = plan;
    if (!before && !after) throw new VersionError(ONLY);
    // The BOM is on it: back to the version before it first (Revert), or, for the first version, on
    // to the next one. Only where the member was told it goes.
    if (current) {
      const to = plan.to;
      if (!to) throw new VersionError(ONLY);
      if (revertTo !== to.id) throw new VersionError(`The BOM is on ${versionLabel(v)}: deleting it puts the BOM back to ${versionLabel(to)}. Open Delete version again to confirm that.`);
      await revertSystem(systemId, to.id, memberId, { tx, check: (moves) => refuseHarm(v, to, moves) });
    }

    const rows = await tx.select({ id: partVersions.id, partId: partVersions.partId }).from(partVersions).where(eq(partVersions.versionId, versionId));
    const nextHas = after ? new Set((await tx.select({ partId: partVersions.partId }).from(partVersions).where(eq(partVersions.versionId, after.id))).map((r) => r.partId)) : new Set<string>();
    // States the next version replaces go; a part must not be standing on one of them.
    const dropped = rows.filter((r) => !after || nextHas.has(r.partId)).map((r) => r.id);
    if (dropped.length) {
      const held = await tx.select({ name: sql<string>`coalesce(${parts.displayName}, ${parts.onshapeName}, ${parts.partNumber}, 'a part')` }).from(parts).where(inArray(parts.versionRowId, dropped));
      if (held.length) throw new VersionError(`${held.length} part${held.length === 1 ? " is" : "s are"} on this version's state (${held.slice(0, 3).map((p) => p.name).join(", ")}${held.length > 3 ? "…" : ""}). Update ${held.length === 1 ? "it" : "them"} to the latest first.`);
    }
    const kept = rows.filter((r) => after && !nextHas.has(r.partId)).map((r) => r.id);
    if (kept.length) await tx.update(partVersions).set({ versionId: after!.id }).where(inArray(partVersions.id, kept));
    // Comments ticked off in it move on with the version that has its states now.
    await tx.update(reviewComments).set({ doneVersionId: after?.id ?? before?.id ?? null }).where(eq(reviewComments.doneVersionId, versionId));
    await tx.delete(systemVersions).where(eq(systemVersions.id, versionId));
  });
}
