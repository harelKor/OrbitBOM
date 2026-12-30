"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import type { ModelKind } from "@/db/schema";
import { requireMember } from "@/lib/auth";
import { loadRobotNumbers } from "@/lib/data/integration";
import { hasCapability } from "@/lib/mode";
import { robotClosed } from "@/lib/projectAccess";
import { numbersOf } from "@/lib/reviews/integration";
import { VersionError } from "@/lib/versions/commit";
import { deleteVersion, previewDelete } from "@/lib/versions/deleteVersion";
import { draftOf, type Draft } from "@/lib/versions/detect";
import { createRobotVersion, deleteRobotVersion } from "@/lib/versions/robotVersions";
import { isUuid } from "@/lib/uuid";

// The CAD page's version tree menu (plan/cad-versions.md, Harel 2026-11-17).

const VID = /^[0-9a-f]{24}$/i;
type Owner = { systemId: string } | { robotId: string };

async function ownerOk(robotId: string, owner: Owner) {
  if ("robotId" in owner) return owner.robotId === robotId;
  const [s] = await db.select({ id: schema.systems.id }).from(schema.systems).where(and(eq(schema.systems.id, owner.systemId), eq(schema.systems.robotId, robotId)));
  return !!s;
}

// A BOM version's Commit window, as it was committed (read-only).
export async function versionDraft(systemId: string, versionId: string): Promise<{ draft?: Draft; error?: string }> {
  await requireMember();
  if (!isUuid(systemId) || !isUuid(versionId)) return { error: "Unknown version." };
  const [row] = await db
    .select()
    .from(schema.systemVersions)
    .where(and(eq(schema.systemVersions.id, versionId), eq(schema.systemVersions.systemId, systemId), eq(schema.systemVersions.state, "committed")));
  return row ? { draft: draftOf(row) } : { error: "That version is gone." };
}

// Delete version: admins only (it takes part history with it). `preview`: nothing is deleted, the
// answer says where the BOM goes back to, for the confirm; the delete then names that version.
export async function deleteTreeVersion(
  robotId: string,
  node: { owner: Owner; kind: ModelKind; did: string | null; vid: string | null; bomIds: string[]; subIds: string[]; ref: { wvm: "v" | "m"; wvmid: string } | null; revertTo?: string | null },
  preview = false,
): Promise<{ error?: string; revertsTo?: { id: string; label: string } | null }> {
  const member = await requireMember();
  if (!member.isAdmin) return { error: "Only an admin deletes versions." };
  const ids = [...node.bomIds, ...node.subIds, robotId, "systemId" in node.owner ? node.owner.systemId : node.owner.robotId, ...(node.revertTo ? [node.revertTo] : [])];
  if (!ids.every(isUuid) || (node.kind !== "final" && node.kind !== "basepart")) return { error: "Unknown version." };
  if ((node.vid && !VID.test(node.vid)) || (node.did && !VID.test(node.did)) || (node.ref && ((node.ref.wvm !== "v" && node.ref.wvm !== "m") || !VID.test(node.ref.wvmid)))) return { error: "Unknown version." };
  if (!(await ownerOk(robotId, node.owner))) return { error: "Unknown system." };
  if (preview === true) {
    try {
      return await previewDelete(node, member.id);
    } catch (err) {
      if (err instanceof VersionError) return { error: err.message };
      throw err;
    }
  }
  try {
    await deleteVersion(node, member.id);
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
  revalidatePath("/robots", "layout");
  return {};
}

// Create version on the whole robot: anyone who may update a system (sync).
export async function makeRobotVersion(robotId: string, name: string, note: string): Promise<{ error?: string; label?: string }> {
  const member = await requireMember();
  if (!(await hasCapability("sync"))) return { error: "Only the CAD Team creates robot versions." };
  if (!isUuid(robotId)) return { error: "Unknown robot." };
  try {
    const v = await createRobotVersion(robotId, member.id, name, note);
    revalidatePath("/robots", "layout");
    return { label: v.name };
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
}

// Save integration on the Integration board (Harel, 2026-12-29): a robot version that keeps the board's
// numbers, read here again, so what's kept is what's true now and not what a page showed.
export async function saveIntegration(robotId: string, name: string): Promise<{ error?: string; label?: string }> {
  const member = await requireMember();
  if (!(await hasCapability("sync"))) return { error: "Only the CAD Team creates robot versions." };
  const now = isUuid(robotId) && !(await robotClosed(robotId)) ? await loadRobotNumbers(robotId) : null;
  if (!now) return { error: "Unknown robot." };
  try {
    const v = await createRobotVersion(robotId, member.id, typeof name === "string" ? name : "", "", numbersOf(now));
    revalidatePath("/robots", "layout");
    return { label: v.name };
  } catch (err) {
    if (err instanceof VersionError) return { error: err.message };
    throw err;
  }
}

export async function removeRobotVersion(robotId: string, id: string): Promise<{ error?: string }> {
  const member = await requireMember();
  if (!member.isAdmin) return { error: "Only an admin deletes versions." };
  if (!isUuid(robotId) || !isUuid(id)) return { error: "Unknown version." };
  await deleteRobotVersion(robotId, id);
  revalidatePath("/robots", "layout");
  return {};
}
