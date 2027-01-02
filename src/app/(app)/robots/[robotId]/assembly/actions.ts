"use server";

import { revalidatePath } from "next/cache";
import { saveApart } from "@/lib/assembly/apartSave";
import { copyGuide } from "@/lib/assembly/copyGuideSave";
import type { AskKind } from "@/lib/assembly/asks";
import { answerAsks, approveSteps, askAbout, deleteStep, fillStills, picturesHold, reorderSteps, saveStep, settlePictures, StepChangedError, StepError, tickStep, type StepInput } from "@/lib/assembly/steps";
import { renameSub } from "@/lib/assembly/subs";
import type { Live } from "@/lib/assembly/live";
import { liveAfterTick, liveWorking } from "@/lib/assembly/liveRead";
import type { Worker } from "@/lib/assembly/working";
import { setWorking } from "@/lib/assembly/workingSave";
import { requireCapability } from "@/lib/mode";
import { myAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// The Assembly page (plan/assembly-guides.md): CAD writes steps (instruct), any member with a team
// ticks them (work). src/lib/assembly/steps.ts checks the rest.
// changed: someone else saved the step meanwhile, nothing was written. unticked: its parts changed, so
// it isn't built any more.
export type StepResult = { error?: string; id?: string; changed?: boolean; unticked?: boolean };
// parts: how many of the step's parts were counted into the robot (or taken out); left: not in stock.
// live: the rows the tick moved, which the page puts in its own data (lib/assembly/live.ts).
export type TickResult = StepResult & { parts?: number; left?: number; live?: Live };

// `redraw: false`: a tick or "I'm on it" answers with the rows it moved instead, and the other phones get them
// from the ticks route: drawing the page again for each press cost every phone at the bench a render (Harel,
// 2026-12-31). No revalidatePath at all there, not even another page's: Next draws the page the press came
// from again for any of them.
async function run(robotId: string, fn: () => Promise<{ id?: string; unticked?: boolean } | void>, redraw = true): Promise<StepResult> {
  if (!isUuid(robotId)) return { error: "Unknown robot." };
  try {
    const r = await fn();
    if (redraw) revalidatePath(`/robots/${robotId}/assembly`);
    return { id: r?.id, ...(r?.unticked && { unticked: true }) };
  } catch (err) {
    if (err instanceof StepChangedError) return { error: err.message, changed: true };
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

// The steps "Take it apart" made, as drafts at the end of a system's (or sub-assembly's) column.
export async function saveApartSteps(robotId: string, input: Parameters<typeof saveApart>[2]): Promise<StepResult> {
  return run(robotId, async () => {
    const member = await requireCapability("instruct");
    if (!isUuid(input?.systemId) || (input.subCode !== null && typeof input.subCode !== "string")) throw new StepError("Unknown step.");
    return saveApart(robotId, member.id, input);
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

// Claude's drafts become steps everyone sees.
export async function approveAssemblySteps(robotId: string, ids: string[]): Promise<StepResult & { count?: number }> {
  let count = 0;
  const r = await run(robotId, async () => {
    await requireCapability("instruct");
    if (!Array.isArray(ids) || ids.length > 1000 || !ids.every(isUuid)) throw new StepError("Unknown step.");
    count = await approveSteps(robotId, ids);
  });
  return { ...r, count };
}

// The stills of a step Claude wrote, drawn in this member's browser. The page isn't drawn again for
// it: what's on screen is the same picture.
export async function fillAssemblyStills(robotId: string, id: string, stills: Parameters<typeof fillStills>[2]): Promise<StepResult> {
  if (!isUuid(robotId) || !isUuid(id) || !stills || typeof stills.shots !== "object") return { error: "Unknown step." };
  await requireCapability("instruct");
  await fillStills(robotId, id, stills);
  return {};
}

// "?" on a picture's sentence, or taken back (`kind` null): any member with a team, on a robot open to them.
export async function askAboutStep(robotId: string, id: string, shot: string, kind: AskKind | null): Promise<StepResult> {
  return run(robotId, async () => {
    const member = await requireCapability("work");
    if (!isUuid(id) || typeof shot !== "string") throw new StepError("Unknown step.");
    const mine = await myAccess(); // null: every project is open
    if (mine && !mine.open.has(robotId)) throw new StepError("Unknown robot.");
    await askAbout(robotId, member.id, id, shot, kind);
  });
}

// CAD's answers: what was asked about a picture is fixed; the pictures Claude drew again are used or dropped;
// a step whose parts changed still shows them right.
export async function settleStep(robotId: string, id: string, what: { fixed: string } | { pictures: "use" | "keep" } | { still: "right" }): Promise<StepResult> {
  return run(robotId, async () => {
    await requireCapability("instruct");
    if (!isUuid(id) || !what || typeof what !== "object") throw new StepError("Unknown step.");
    if ("fixed" in what) await answerAsks(robotId, id, String(what.fixed));
    else if ("pictures" in what) await settlePictures(robotId, id, what.pictures === "use");
    else await picturesHold(robotId, id);
  });
}

// The pair's other robot's guide, into a system here (null: the robot's own column) that has no steps yet.
export async function copyAssemblyGuide(robotId: string, systemId: string | null): Promise<StepResult & { steps?: number; look?: number; qa?: number }> {
  let copied = {};
  const r = await run(robotId, async () => {
    const member = await requireCapability("instruct");
    if (systemId !== null && !isUuid(systemId)) throw new StepError("That system isn't on this robot.");
    copied = await copyGuide(robotId, member.id, systemId);
  });
  return { ...r, ...copied };
}

// "I'm on it" on a step, or taken back. `by`: someone else is on it, and nothing was saved: the page asks
// and sends their id as `over`.
export async function workOnAssemblyStep(robotId: string, id: string, on: boolean, over: string | null = null): Promise<StepResult & { by?: Worker; live?: Live }> {
  let by: Worker | undefined;
  let live: Live | undefined;
  const r = await run(
    robotId,
    async () => {
      const member = await requireCapability("work");
      if (!isUuid(id) || (over !== null && !isUuid(over))) throw new StepError("Unknown step.");
      const mine = await myAccess(); // null: every project is open
      if (mine && !mine.open.has(robotId)) throw new StepError("Unknown robot.");
      const w = await setWorking(robotId, member.id, id, !!on, over);
      if ("gone" in w) throw new StepError("That step is gone. Reload the page.");
      if ("done" in w) throw new StepError("That step is done already.");
      if ("by" in w) by = w.by;
      live = await liveWorking(robotId);
    },
    false,
  );
  return { ...r, ...(by && { by }), ...(live && { live }) };
}

export async function renameAssemblySub(robotId: string, systemId: string, code: string, name: string): Promise<StepResult> {
  return run(robotId, async () => {
    await requireCapability("instruct");
    if (!isUuid(systemId) || typeof code !== "string" || typeof name !== "string") throw new StepError("Unknown sub-assembly.");
    await renameSub(robotId, systemId, code, name);
  });
}

// The dashboard's Assembly box counts the parts too: it's drawn anew when opened, and the browser keeps one it
// showed for at most 30 s (staleTimes in next.config.ts), as it does for another phone's tick.
export async function tickAssemblyStep(robotId: string, id: string, done: boolean): Promise<TickResult> {
  let counted: TickResult = {};
  const r = await run(
    robotId,
    async () => {
      const member = await requireCapability("work");
      if (!isUuid(id)) throw new StepError("Unknown step.");
      const mine = await myAccess(); // null: every project is open
      if (mine && !mine.open.has(robotId)) throw new StepError("Unknown robot.");
      const c = await tickStep(robotId, member.id, id, !!done);
      counted = { parts: c.add.length, left: c.left, live: await liveAfterTick(robotId, id, c.add.map((x) => x.id)) };
    },
    false,
  );
  return { ...r, ...counted };
}
