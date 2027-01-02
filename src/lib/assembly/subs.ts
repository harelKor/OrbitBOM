import "server-only";
import { and, eq, inArray, notInArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, deletedRecords, systems } from "@/db/schema";
import { deleteToTrash } from "@/lib/trash";
import { SUB_CODE } from "./groups";
import { stillKeys } from "./guide";
import { StepError } from "./steps";

// A system's sub-assemblies, made by the team (Harel, 2026-12-20): each one is made by a
// sub-assembly step in its system's column ("+ Sub-assembly here"), which holds its name and its
// parts; deleting that step deletes the sub-assembly with its steps (into Recently deleted,
// 2026-12-21). A part is in at most one.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const MAX_SUB_NAME = 80;

// The sub-assembly's parts become exactly `keys` (items: a part, or one copy "<key>#<copy>"): its
// others go back to the system, and one in another sub-assembly moves into this one. A whole part
// takes its single copies from wherever they were; a single copy outranks a whole part elsewhere.
export async function setSubParts(tx: Tx, systemId: string, code: string, keys: string[]) {
  await tx.delete(assemblySubParts).where(and(eq(assemblySubParts.systemId, systemId), eq(assemblySubParts.code, code), keys.length ? notInArray(assemblySubParts.partKey, keys) : undefined));
  const wholes = keys.filter((k) => !k.includes("#"));
  if (wholes.length)
    await tx
      .delete(assemblySubParts)
      .where(and(eq(assemblySubParts.systemId, systemId), sql`${assemblySubParts.partKey} like '%#%'`, sql`split_part(${assemblySubParts.partKey}, '#', 1) in (${sql.join(wholes.map((w) => sql`${w}`), sql`, `)})`));
  if (keys.length)
    await tx
      .insert(assemblySubParts)
      .values(keys.map((partKey) => ({ systemId, partKey, code })))
      .onConflictDoUpdate({ target: [assemblySubParts.systemId, assemblySubParts.partKey], set: { code } });
}

// Deletes a sub-assembly: its own steps (their ticks with them), the steps that open it, its
// parts list and itself, as one entry of Settings → Recently deleted (lib/trash.ts): Bring back
// puts it all back, stills included; the stills leave R2 only when the entry is purged.
export async function dropSub(tx: Tx, systemId: string, code: string, memberId: string | null): Promise<{ steps: number }> {
  const doomed = await tx
    .select({ id: assemblySteps.id, imageKey: assemblySteps.imageKey, guide: assemblySteps.guide, nextGuide: assemblySteps.nextGuide })
    .from(assemblySteps)
    .where(and(eq(assemblySteps.systemId, systemId), or(eq(assemblySteps.subCode, code), and(eq(assemblySteps.kind, "sub"), eq(assemblySteps.subRef, code)))));
  const ids = doomed.map((d) => d.id);
  const [sub] = await tx
    .select({ name: assemblySubs.name, system: systems.name })
    .from(assemblySubs)
    .innerJoin(systems, eq(systems.id, assemblySubs.systemId))
    .where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)));
  const [sys] = sub ? [] : await tx.select({ name: systems.name }).from(systems).where(eq(systems.id, systemId));
  await deleteToTrash(tx, {
    kind: "sub",
    label: `${sub?.name ?? code} · ${sub?.system ?? sys?.name ?? "system"}`,
    root: assemblySubs,
    where: and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code))!,
    also: [
      ...(ids.length ? [{ root: assemblySteps, where: inArray(assemblySteps.id, ids) }] : []),
      { root: assemblySubParts, where: and(eq(assemblySubParts.systemId, systemId), eq(assemblySubParts.code, code))! },
    ],
    // Steps that brought them in let go of them (ASM-4), and get them back on restore.
    arrays: [assemblySteps.stepRefs, assemblySteps.needs].map((column) => ({ table: assemblySteps, column, values: ids })),
    memberId,
    fileKeys: doomed.flatMap(stillKeys),
  });
  return { steps: ids.length };
}

// Codes of this system's sub-assemblies in Recently deleted: a new one never takes one, so Bring
// back can't land on top of it.
export async function trashedSubCodes(tx: Tx, systemId: string): Promise<string[]> {
  const res = await tx.execute<{ code: string }>(sql`
    select distinct r->>'code' as code
    from ${deletedRecords} d
    cross join lateral jsonb_array_elements(d.rows->'tables') t
    cross join lateral jsonb_array_elements(t->'rows') r
    where d.kind = 'sub' and t->>'table' = 'assembly_subs' and r->>'systemId' = ${systemId}`);
  return res.rows.map((r) => r.code).filter(Boolean);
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

// A sub-assembly with its steps, into Recently deleted (MCP; the page deletes its step, which does the same).
export async function deleteSub(robotId: string, systemId: string, code: string, memberId: string | null) {
  await checkSystem(robotId, systemId);
  await db.transaction((tx) => dropSub(tx, systemId, code, memberId));
}
