import "server-only";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts, assemblySubs, systems } from "@/db/schema";
import { systemPartKeys } from "@/lib/data/assembly";
import { deleteObject } from "@/lib/storage/r2";
import { SUB_CODE } from "./groups";
import { StepError } from "./steps";

// A system's sub-assemblies, made by the team (Harel, 2026-12-20): the whole list in its order and
// which part is in which, saved at once from the Assembly page's Sub-assemblies panel (CAD: the
// action checks `instruct`) or the MCP tool. A sub-assembly left out is deleted with its steps
// (its own column and the sub-assembly steps that open it).
export type SubsInput = {
  subs: { code: string; name: string; isNew?: boolean }[]; // in order
  parts: Record<string, string>; // part key → its sub-assembly's code; a part left out is in none
};

const MAX_SUBS = 60;
const MAX_NAME = 80;

export async function saveSubs(robotId: string, systemId: string, input: SubsInput): Promise<{ deletedSubs: number; deletedSteps: number }> {
  const [sys] = await db.select({ id: systems.id }).from(systems).where(and(eq(systems.id, systemId), eq(systems.robotId, robotId)));
  if (!sys) throw new StepError("That system isn't on this robot.");
  const list = Array.isArray(input?.subs) ? input.subs : [];
  if (list.length > MAX_SUBS) throw new StepError(`At most ${MAX_SUBS} sub-assemblies in a system.`);
  const subs = list.map((x) => ({ code: String(x?.code ?? ""), name: String(x?.name ?? "").trim().slice(0, MAX_NAME), isNew: !!x?.isNew }));
  if (subs.some((x) => !SUB_CODE.test(x.code))) throw new StepError("Unknown sub-assembly.");
  if (new Set(subs.map((x) => x.code)).size !== subs.length) throw new StepError("Two sub-assemblies share a code. Reload the page.");
  if (subs.some((x) => !x.name)) throw new StepError("Give every sub-assembly a name.");
  const keys = await systemPartKeys(systemId);
  const codes = new Set(subs.map((x) => x.code));
  const members = Object.entries(input?.parts && typeof input.parts === "object" ? input.parts : {}).filter(([k, c]) => keys.has(k) && typeof c === "string" && codes.has(c));

  const stills: string[] = [];
  const out = await db.transaction(async (tx) => {
    // One save per system at a time.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assembly-subs:${systemId}`}))`);
    const old = await tx.select({ code: assemblySubs.code }).from(assemblySubs).where(eq(assemblySubs.systemId, systemId));
    const had = new Set(old.map((r) => r.code));
    for (const x of subs) {
      if (x.isNew && had.has(x.code)) throw new StepError("Someone else changed the sub-assemblies meanwhile. Reload the page.");
      if (!x.isNew && !had.has(x.code)) throw new StepError("A sub-assembly was deleted meanwhile. Reload the page.");
    }
    const gone = [...had].filter((c) => !codes.has(c));
    let deletedSteps = 0;
    if (gone.length) {
      const doomed = await tx
        .select({ id: assemblySteps.id, imageKey: assemblySteps.imageKey })
        .from(assemblySteps)
        .where(and(eq(assemblySteps.systemId, systemId), or(inArray(assemblySteps.subCode, gone), and(eq(assemblySteps.kind, "sub"), inArray(assemblySteps.subRef, gone)))));
      if (doomed.length) {
        const ids = doomed.map((d) => d.id);
        await tx.delete(assemblySteps).where(inArray(assemblySteps.id, ids));
        // Steps that brought them in let go of them (ASM-4).
        for (const id of ids) {
          await tx
            .update(assemblySteps)
            .set({ stepRefs: sql`array_remove(${assemblySteps.stepRefs}, ${id}::uuid)` })
            .where(and(eq(assemblySteps.systemId, systemId), sql`${id}::uuid = any(${assemblySteps.stepRefs})`));
        }
        stills.push(...doomed.flatMap((d) => (d.imageKey ? [d.imageKey] : [])));
        deletedSteps = doomed.length;
      }
      await tx.delete(assemblySubs).where(and(eq(assemblySubs.systemId, systemId), inArray(assemblySubs.code, gone)));
    }
    for (const [i, x] of subs.entries()) {
      await tx
        .insert(assemblySubs)
        .values({ systemId, code: x.code, name: x.name, position: i })
        .onConflictDoUpdate({ target: [assemblySubs.systemId, assemblySubs.code], set: { name: x.name, position: i } });
    }
    await tx.delete(assemblySubParts).where(eq(assemblySubParts.systemId, systemId));
    if (members.length) await tx.insert(assemblySubParts).values(members.map(([partKey, code]) => ({ systemId, partKey, code })));
    return { deletedSubs: gone.length, deletedSteps };
  });
  for (const key of stills) await deleteObject(key).catch(() => {});
  return out;
}

// A sub-assembly's name (from its own page).
export async function renameSub(robotId: string, systemId: string, code: string, name: string) {
  const clean = String(name ?? "").trim().slice(0, MAX_NAME);
  if (!clean) throw new StepError("Give the sub-assembly a name.");
  if (!SUB_CODE.test(code)) throw new StepError("Unknown sub-assembly.");
  const [sys] = await db.select({ id: systems.id }).from(systems).where(and(eq(systems.id, systemId), eq(systems.robotId, robotId)));
  if (!sys) throw new StepError("That system isn't on this robot.");
  const done = await db
    .update(assemblySubs)
    .set({ name: clean })
    .where(and(eq(assemblySubs.systemId, systemId), eq(assemblySubs.code, code)))
    .returning({ code: assemblySubs.code });
  if (!done.length) throw new StepError("That sub-assembly is gone. Reload the page.");
}
