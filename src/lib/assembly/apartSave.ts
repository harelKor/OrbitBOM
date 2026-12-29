import "server-only";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { assemblySteps, assemblySubParts } from "@/db/schema";
import type { ApartStep } from "./apart";
import { itemKey } from "./copies";
import { saveStep, StepError } from "./steps";

// What "Take it apart" made (apart.ts), written as drafts in one go: all of it or nothing, at the end of
// its column, each sub-assembly with its own steps. Returns the first new step.
const MOST_STEPS = 300;

export async function saveApart(robotId: string, memberId: string, input: { systemId: string; subCode: string | null; steps: ApartStep[] }): Promise<{ id: string; count: number }> {
  const { systemId, subCode } = input;
  const steps = Array.isArray(input.steps) ? input.steps : [];
  const inner = (s: ApartStep) => (s?.kind === "sub" && Array.isArray(s.inner) ? s.inner : []);
  const every = steps.flatMap((s) => [s, ...inner(s)]);
  if (!steps.length || every.length > MOST_STEPS) throw new StepError(steps.length ? "That's too many steps at once." : "Nothing was taken off yet.");
  if (every.some((s) => !s || (s.kind !== "step" && s.kind !== "sub") || !Array.isArray(s.partKeys) || !s.partKeys.length) || steps.some((s) => inner(s).some((x) => x.kind !== "step"))) throw new StepError("Unknown step.");
  return db.transaction(async (tx) => {
    // The column's own lock (saveStep takes it again): the same list sent twice, or a step written
    // meanwhile with one of these parts, isn't written over.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`assembly:${systemId}:${subCode ?? ""}`}))`);
    const used = (await tx.select({ keys: assemblySteps.partKeys }).from(assemblySteps).where(and(eq(assemblySteps.systemId, systemId), subCode ? eq(assemblySteps.subCode, subCode) : isNull(assemblySteps.subCode)))).flatMap((r) => r.keys);
    const inSubs = subCode ? [] : (await tx.select({ key: assemblySubParts.partKey }).from(assemblySubParts).where(eq(assemblySubParts.systemId, systemId))).map((r) => r.key);
    const taken = new Set([...used, ...inSubs]);
    const partly = new Set([...taken].filter((k) => k.includes("#")).map(itemKey));
    // A whole part meets any copy of it; two single copies only each other.
    if (steps.some((s) => s.partKeys.some((k) => taken.has(k) || (typeof k === "string" && (k.includes("#") ? taken.has(itemKey(k)) : partly.has(k)))))) throw new StepError("Some of these parts are in a step already. Close this window and open it again: they are left out then.");
    const write = (s: ApartStep, column: string | null) =>
      saveStep(
        robotId,
        memberId,
        {
          systemId,
          subCode: column,
          kind: s.kind,
          subRef: null,
          sub: s.kind === "sub" ? { name: s.name, partKeys: s.partKeys } : undefined,
          title: s.title,
          body: "",
          critical: false,
          partKeys: s.kind === "sub" ? [] : s.partKeys,
          camera: s.camera,
          imageKey: null,
          guide: s.guide,
          draft: true,
        },
        tx,
      );
    let first: string | null = null;
    for (const s of steps) {
      const saved = await write(s, subCode);
      first ??= saved.id;
      for (const x of inner(s)) await write(x, saved.subRef);
    }
    return { id: first!, count: every.length };
  });
}
