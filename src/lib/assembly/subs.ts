import "server-only";
import { and, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, systems } from "@/db/schema";
import { deleteObject } from "@/lib/storage/r2";
import { SUB_CODE } from "./groups";
import { StepError } from "./steps";

// A system's sub-assemblies, made by the team (Harel, 2026-12-20): each one is made by a
// sub-assembly step in its system's column ("+ Sub-assembly here"), which holds its name and its
// parts; deleting that step deletes the sub-assembly with its steps. A part is in at most one.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const MAX_SUB_NAME = 80;

// The sub-assembly's parts become exactly `keys`: its others go back to the system, and a key
// in another sub-assembly moves into this one.
export async function setSubParts(tx: Tx, systemId: string, code: string, keys: string[]) {
  await tx.delete(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId), eq(assemblySubParts.code, code), keys.length ? notInArray(assemblySubParts.partKey, keys) : undefined));
  if (keys.length)
    await tx
      .insert(assemblySubParts)
      .values(keys.map((partKey) => ({ systemId, partKey, code })))
      .onConflictDoUpdate({ target: [assemblySubParts.systemId, assemblySubParts.partKey], set: { code } });
}

// Deletes a sub-assembly: its own steps, the steps that open it, its parts list and itself.
// Returns the stills to delete once the transaction is through and how many steps went.
export async function dropSub(tx: Tx, systemId: string, code: string): Promise<{ stills: string[]; steps: number }> {
  const doomed = await tx
    .select({ id: assemblySteps.id, imageKey: assemblySteps.imageKey })
    .from(assemblySteps)
    .where(and(eq(assemblySteps.systemId, systemId), or(eq(assemblySteps.subCode, code), and(eq(assemblySteps.kind, "sub"), eq(assemblySteps.subRef, code)))));
  const ids = doomed.map((d) => d.id);
  if (ids.length) {
    await tx.delete(assemblySteps).where(inArray(assemblySteps.id, ids));
    // Steps that brought them in let go of them (ASM-4).
    for (const id of ids) {
      await tx
        .update(assemblySteps)
        .set({ stepRefs: sql`array_remove(${assemblySteps.stepRefs}, ${id}::uuid)` })
        .where(and(eq(assemblySteps.systemId, systemId), sql`${id}::uuid = any(${assemblySteps.stepRefs})`));
    }
  }
  await tx.delete(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId), eq(assemblySubParts.code, code)));
  await tx.delete(assemblySubs).where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)));
  return { stills: doomed.flatMap((d) => (d.imageKey ? [d.imageKey] : [])), steps: ids.length };
}

async function checkSystem(robotId: string, systemId: string) {
  const [sys] = await db.select({ id: systems.id }).from(systems).where(and(eq(systems.id, systemId), eq(systems.robotId, robotId)));
  if (!sys) throw new StepError("That system isn't on this robot.");
}

// A sub-assembly's name (from its own page, or MCP).
export async function renameSub(robotId: string, systemId: string, code: string, name: string) {
  const clean = String(name ?? "").trim().slice(0, MAX_SUB_NAME);
  if (!clean) throw new StepError("Give the sub-assembly a name.");
  if (!SUB_CODE.test(code)) throw new StepError("Unknown sub-assembly.");
  await checkSystem(robotId, systemId);
  const done = await db
    .update(assemblySubs)
    .set({ name: clean })
    .where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)))
    .returning({ code: assemblySubs.code });
  if (!done.length) throw new StepError("That sub-assembly is gone. Reload the page.");
}

// Parts into a sub-assembly (code), or out of any (null) (MCP).
export async function moveSubParts(robotId: string, systemId: string, keys: string[], code: string | null) {
  await checkSystem(robotId, systemId);
  if (!keys.length) return;
  await db.transaction(async (tx) => {
    if (code === null) {
      await tx.delete(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId), inArray(assemblySubParts.partKey, keys)));
      return;
    }
    const [sub] = await tx.select({ code: assemblySubs.code }).from(assemblySubs).where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)));
    if (!sub) throw new StepError("That sub-assembly is gone. Reload the page.");
    await tx
      .insert(assemblySubParts)
      .values(keys.map((partKey) => ({ systemId, partKey, code })))
      .onConflictDoUpdate({ target: [assemblySubParts.systemId, assemblySubParts.partKey], set: { code } });
  });
}

// A sub-assembly with its steps (MCP; the page deletes its step, which does the same).
export async function deleteSub(robotId: string, systemId: string, code: string) {
  await checkSystem(robotId, systemId);
  const { stills } = await db.transaction((tx) => dropSub(tx, systemId, code));
  for (const key of stills) await deleteObject(key).catch(() => {});
}
