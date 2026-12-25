"use server";

import { revalidatePath } from "next/cache";
import { deleteStep, reorderSteps, saveStep, StepError, tickStep, type StepInput } from "@/lib/assembly/steps";
import { renameSub } from "@/lib/assembly/subs";
import { requireCapability } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";

// The Assembly page (plan/assembly-guides.md): CAD writes steps (instruct), any member with a team
// ticks them (work). src/lib/assembly/steps.ts checks the rest.
export type StepResult = { error?: string; id?: string };
// parts: how many of the step's parts were counted into the robot (or taken out); left: not in stock.
export type TickResult = StepResult & { parts?: number; left?: number };

async function run(robotId: string, fn: () => Promise<{ id?: string } | void>): Promise<StepResult> {
  if (!isUuid(robotId)) return { error: "Unknown robot." };
  try {
    const r = await fn();
    revalidatePath(`/robots/${robotId}/assembly`);
    return { id: r?.id };
  } catch (err) {
    if (err instanceof StepError) return { error: err.message };
    if (err instanceof Error && err.message.startsWith("Only ")) return { error: err.message };
    if (err instanceof Error && err.message.startsWith("Ask an admin")) return { error: err.message };
    throw err;
  }
}

export async function saveAssemblyStep(robotId: string, input: StepInput): Promise<StepResult> {
  return run(robotId, async () => {
    const member = await requireCapability("instruct");
    if ((input?.systemId !== null && !isUuid(input?.systemId)) || (input.id && !isUuid(input.id)) || (input.before && !isUuid(input.before))) throw new StepError("Unknown step.");
    return saveStep(robotId, member.id, input);
  });
}

export async function reorderAssemblySteps(robotId: string, systemId: string | null, subCode: string | null, ids: string[]): Promise<StepResult> {
  return run(robotId, async () => {
    await requireCapability("instruct");
    if ((systemId !== null && !isUuid(systemId)) || (subCode !== null && typeof subCode !== "string") || !Array.isArray(ids) || !ids.every(isUuid)) throw new StepError("Unknown step.");
    await reorderSteps(robotId, systemId, subCode, ids);
  });
}

export async function deleteAssemblyStep(robotId: string, id: string): Promise<StepResult> {
  return run(robotId, async () => {
    const member = await requireCapability("instruct");
    if (!isUuid(id)) throw new StepError("Unknown step.");
    await deleteStep(robotId, member.id, id);
  });
}

export async function renameAssemblySub(robotId: string, systemId: string, code: string, name: string): Promise<StepResult> {
  return run(robotId, async () => {
    await requireCapability("instruct");
    if (!isUuid(systemId) || typeof code !== "string" || typeof name !== "string") throw new StepError("Unknown sub-assembly.");
    await renameSub(robotId, systemId, code, name);
  });
}

export async function tickAssemblyStep(robotId: string, id: string, done: boolean): Promise<TickResult> {
  let counted: TickResult = {};
  const r = await run(robotId, async () => {
    const member = await requireCapability("work");
    if (!isUuid(id)) throw new StepError("Unknown step.");
    const c = await tickStep(robotId, member.id, id, !!done);
    counted = { parts: c.add.length, left: c.left };
    // The dashboard's Assembly box counts them too.
    if (c.add.length) revalidatePath(`/robots/${robotId}`);
  });
  return { ...r, ...counted };
}
