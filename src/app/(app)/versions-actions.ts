"use server";

import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth";
import { getMode, requireCapability, statusChangeDenied } from "@/lib/mode";
import { tickComments } from "@/lib/reviews/comments";
import { OnshapeError } from "@/lib/onshape/client";
import { isUuid } from "@/lib/uuid";
import { commitDraft, VersionError } from "@/lib/versions/commit";
import { checkSystem, type Draft } from "@/lib/versions/detect";
import { checkModelUpdate, commitModelUpdate, pinModelToVersion, rebuildAtLastCheck } from "@/lib/versions/cad";
import type { CadChange } from "@/lib/versions/cadDiff";
import type { Together } from "@/lib/versions/moves";
import type { ModelKind } from "@/db/schema";
import { releaseBomVersion } from "@/lib/versions/onshapeName";
import { listPartVersions, revertSystem, updatePartToLatest, type PartVersionEntry } from "@/lib/versions/history";
import type { FabUpdateVia } from "@/lib/versions/release";
import { isPiecesAnswer, updateFab, type PiecesAnswer } from "@/lib/versions/fabUpdate";
import { dismissFabUpdateNotice } from "@/lib/versions/fabUpdates";
import { robotLabelOf, systemScope } from "@/lib/data/robotScope";
import { scopedMessage } from "@/lib/robotScope";

export type CheckResult = { draft?: Draft | null; error?: string; calls?: number; applied?: boolean };

// Rebuild model, offered when Update system finds nothing new (Harel, 2026-11-18): the next 3D
// build reads this system's assembly again, where that check read it (its mates, and parts that were
// only moved). The browser runs the build.
export async function rebuildSystemModel(systemId: string): Promise<{ error?: string; robotId?: string }> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId)) return { error: "Unknown system." };
  if (!member.onshapeConnected) return { error: "Connect your Onshape account first (Profile → Connect Onshape)." };
  const robotId = await rebuildAtLastCheck(systemId);
  return robotId ? { robotId } : { error: "Unknown system." };
}

// Update System (and the Onshape panel opening a system): checks the Manufacture assembly for
// changes and returns what is waiting to be committed. `quick` skips the BOM when the document
// didn't change since the last check. A member pressed either one, so both may use the calls kept
// for updates (audit ONS2-4).
export async function checkForChanges(systemId: string, quick = false): Promise<CheckResult> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId)) return { error: "Unknown system." };
  if (!member.onshapeConnected) return { error: "Connect your Onshape account first (Profile → Connect Onshape)." };
  try {
    const r = await checkSystem(systemId, member.id, { force: !quick, priority: true });
    if (!r.unchanged) revalidatePath("/robots", "layout");
    return { draft: r.draft, calls: r.calls, applied: r.applied };
  } catch (err) {
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}

// `rebuild`: the robot whose 3D model should be rebuilt now (Update 3D views was ticked).
export type CommitResult = { error?: string; message?: string; rebuild?: string };

// Commit changes: the draft the member reviewed becomes the system's next version. With `only`
// (a change's key), just that part is committed and the rest stay Outdated. `tick`: CAD Review
// comments ticked off in the window, done at the version committed. A whole commit also makes
// Onshape's "V<next> BOM release" version (onshapeName.ts); `note` is the site version's name and
// that version's description. `update3d` (Harel, 2026-11-11): the 3D views move to this version
// too; without it only the BOM and its export files do, which saves the 3D export's calls.
export async function commitChanges(systemId: string, draftId: string, seen: string, note: string, only?: string, tick: string[] = [], update3d = false, pieces: Record<string, PiecesAnswer> = {}): Promise<CommitResult> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId) || !isUuid(draftId)) return { error: "Unknown system." };
  try {
    const name = note.trim().slice(0, 120);
    const c = await commitDraft(systemId, member.id, { draftId, seen, name, only });
    const ticked = await tickComments(member, await getMode(), systemId, tick.filter(isUuid), c.versionId);
    // Making Onshape's version can take minutes, so what must not be lost to a restart meanwhile comes
    // before it: the 3D on this BOM version (and on Onshape's own once it's made), the answers below.
    if (update3d) await pinModelToVersion(systemId, c.versionId);
    // The pieces already made at the old shape, as answered in the window. One that can't be saved
    // never undoes the commit: its part keeps the red Changed tag, which asks again.
    let unsaved = 0;
    for (const [partId, answer] of Object.entries(pieces)) {
      if (!isUuid(partId) || !isPiecesAnswer(answer) || !c.changed.includes(partId)) continue;
      const denied = answer === "again" ? await statusChangeDenied([partId], { status: "Reproduction", note: NEW_SHAPE }) : null;
      if (denied) unsaved++;
      else
        await updateFab(partId, member.id, { pieces: answer }).catch((err) => {
          console.error("Old pieces not settled", partId, err);
          unsaved++;
        });
    }
    // Onshape failing never undoes the commit. A single part's commit makes no Onshape version.
    const named = only ? {} : await releaseBomVersion(systemId, c.versionId, name, member);
    const rebuild = update3d ? ((await pinModelToVersion(systemId, c.versionId)) ?? undefined) : undefined;
    revalidatePath("/robots", "layout");
    const label = named.label ?? c.label;
    const warning = (c.unknownMachines.length ? ` Unknown machines in Onshape: ${c.unknownMachines.join(", ")}.` : "") + (named.note ? ` ${named.note}` : "");
    const left = unsaved ? ` ${unsaved === 1 ? "1 answer" : `${unsaved} answers`} about pieces already made couldn't be saved: see the red Changed tag.` : "";
    const done = left + (ticked ? ` ${ticked} ${ticked === 1 ? "comment" : "comments"} sent To check.` : "");
    // Robot B and Robot A share the CAD as branches: the message says which one (Harel, 2026-12-16).
    const scope = await systemScope(systemId);
    if (only) return { message: scopedMessage(`Committed to ${label}.${done}`, scope), rebuild };
    return { message: scopedMessage(`Committed as ${label}: ${c.added.length} added, ${c.updated} updated, ${c.removed.length} removed.${warning}${done}`, scope), rebuild };
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
}

// Update CAD (a system's Final) and Update Basepart (a system's or the robot's own) in the
// Onshape panel (lib/versions/cad.ts): a check that the Commit window shows, then the commit.
export type CadOwner = { systemId: string } | { robotId: string };
// `rebuildOnly`: nothing to compare (the robot's own Basepart once systems have theirs): just
// rebuild that robot's Basepart model.
export type CadCheck = { error?: string; draftId?: string; changes?: CadChange[]; together?: Together; oneName?: string[]; calls?: number; robotId?: string; rebuildOnly?: string };
export type CadResult = { error?: string; message?: string; rebuild?: string; calls?: number };

// "Make again" on a part whose design changed: the reason Reproduction asks for.
const NEW_SHAPE = "The design changed";
const validOwner = (o: CadOwner) => ("systemId" in o ? isUuid(o.systemId) : isUuid(o.robotId));

export async function checkCad(kind: ModelKind, owner: CadOwner): Promise<CadCheck> {
  const member = await requireCapability("sync");
  if (!validOwner(owner)) return { error: "Unknown system." };
  if (!member.onshapeConnected) return { error: "Connect your Onshape account first (Profile → Connect Onshape)." };
  try {
    const d = await checkModelUpdate(kind === "basepart" ? "basepart" : "final", "systemId" in owner ? { systemId: owner.systemId } : { robotId: owner.robotId }, member.id);
    return { draftId: d.id, changes: d.changes, together: d.together, oneName: d.plan.oneName, calls: d.calls, robotId: d.robotId };
  } catch (err) {
    if (err instanceof OnshapeError && err.status === 409 && "robotId" in owner) return { rebuildOnly: owner.robotId };
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}

export async function commitCad(kind: ModelKind, owner: CadOwner, draftId: string, makeVersion: boolean, name = ""): Promise<CadResult> {
  const member = await requireCapability("sync");
  if (!validOwner(owner) || !isUuid(draftId)) return { error: "Unknown system." };
  if (!member.onshapeConnected) return { error: "Connect your Onshape account first (Profile → Connect Onshape)." };
  try {
    const own = "systemId" in owner ? { systemId: owner.systemId } : { robotId: owner.robotId };
    const r = await commitModelUpdate(kind === "basepart" ? "basepart" : "final", own, draftId, member.id, { makeVersion, name });
    revalidatePath("/robots", "layout");
    const scope = "systemId" in owner ? await systemScope(owner.systemId) : await robotLabelOf(owner.robotId);
    return { message: scopedMessage(`${kind === "basepart" ? "Basepart" : "CAD"} updated as ${r.label}.`, scope), rebuild: r.robotId, calls: r.calls };
  } catch (err) {
    if (err instanceof OnshapeError) return { error: err.message };
    throw err;
  }
}

// Revert: the system's parts go back to their state in a version (Onshape isn't touched).
export async function revertToVersion(systemId: string, versionId: string): Promise<CommitResult> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId) || !isUuid(versionId)) return { error: "Unknown version." };
  try {
    const r = await revertSystem(systemId, versionId, member.id);
    revalidatePath("/robots", "layout");
    return { message: scopedMessage(`Reverted to ${r.label}: ${r.moved} ${r.moved === 1 ? "part" : "parts"} changed.`, await systemScope(systemId)) };
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
}

// An Outdated part's Update after a Revert: it takes its newest committed state.
export async function updateToLatest(systemId: string, partId: string): Promise<CommitResult> {
  const member = await requireCapability("sync");
  if (!isUuid(systemId) || !isUuid(partId)) return { error: "Unknown part." };
  try {
    await updatePartToLatest(systemId, partId, member.id);
    revalidatePath("/robots", "layout");
    return { message: "Updated." };
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
}

// The part window's Versions button: the versions that changed this part, with its releases.
export async function partVersionHistory(partId: string): Promise<{ systemId?: string | null; entries?: PartVersionEntry[]; error?: string }> {
  await requireMember();
  if (!isUuid(partId)) return { error: "Unknown part." };
  return listPartVersions(partId);
}

// "Update fab version": To Fab takes the part's latest committed state, its status unchanged.
// Any team that works parts may press it, Shop Fab's Build members too: the warning on a changed
// part offers it there (Harel, 2026-12-22). `via` says where, for Shop Fab's notice. `ask`: that many
// pieces are made at the old shape, so nothing changed yet: call again with the member's answer.
export async function updateFabVersion(partId: string, via: FabUpdateVia = "bom", pieces?: PiecesAnswer): Promise<CommitResult & { ask?: number }> {
  const member = await requireCapability("work");
  if (!isUuid(partId)) return { error: "Unknown part." };
  const answer = isPiecesAnswer(pieces) ? pieces : undefined;
  const denied = answer === "again" ? await statusChangeDenied([partId], { status: "Reproduction", note: NEW_SHAPE }) : null;
  if (denied) return { error: denied };
  const r = await updateFab(partId, member.id, { via: via === "shop_fab" ? "shop_fab" : "bom", pieces: answer });
  if (!r) return { error: "That part is gone." };
  if (r.ask) return { ask: r.ask };
  revalidatePath("/robots", "layout");
  return { message: answer === "again" ? "The part is made again at its latest version." : "Shop Fab now shows the part's latest version." };
}

// Shop Fab's "this part was updated" notice, closed for this member only.
export async function dismissFabUpdate(id: string): Promise<{ error?: string }> {
  const member = await requireMember();
  if (!isUuid(id)) return { error: "Unknown notice." };
  await dismissFabUpdateNotice(id, member.id);
  return {};
}
