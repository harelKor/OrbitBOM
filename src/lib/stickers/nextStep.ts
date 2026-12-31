import { READY_FOR_QA } from "@/config/statuses";
import { inRobotOf } from "@/lib/assembly/inRobot";
import { fabCounts, isSentBackStatus, isWaiting, stockOf } from "@/lib/fab";
import { homeOf, organiseState, type KeptIn, type Organised } from "@/lib/parts/keptIn";
import { areaOf, computeStatus, statusQuantity } from "@/lib/status";
import type { Verdict } from "./state";

// What a member holding a scanned part does next (the sticker page, /s/<code>): at most two steps, the
// most likely one first (drawn big), only while the sticker says it's still the right shape. The page
// hides what the member's mode can't do; the server checks every save anyway.

export type NextStep =
  | { kind: "qa" } // Ready QA: open its QA checklist
  | { kind: "toQa" } // made and held at its machine ("No" to Move to QA?): move it on
  | { kind: "toPost" } // …or P-P first
  | { kind: "postDone" } // in Post Processing: all of it done, on to Ready QA
  | { kind: "take"; bare: boolean } // nobody has it yet: I'm on it. `bare`: no material, so it can't start
  | { kind: "addOne" } // being made: one more piece
  | { kind: "allMade"; left: number } // being made: every piece left
  | { kind: "putAway"; place: KeptIn } // not where its status says it belongs (To organise)
  | { kind: "broke" }; // in a playing robot: This broke

// `make`: the mode works parts through the shop (Shop Fab's I'm on it / All made). `work`: any team.
// `review`: approves QA. `playing`: the part's robot is in the Playing phase.
export type StepRights = { work: boolean; make: boolean; review: boolean; playing: boolean };

// The statuses a part is at a machine with, counting pieces (the card's "+").
const AT_MACHINE: readonly string[] = ["Released", "Gcoded", "In Process 1", "Released P2+", "In Process 2+"];
const POST = "Post Processing";

// `batch`: its batch at the machine it's at (fabNow.ts). While all of it waits nobody has the part, and
// "I'm on it" comes before any counting (Harel, 2026-12-31); once somebody is on the batch, its other
// parts are next on their table.
export function nextSteps(part: Organised & { inRobot?: number | null; material: string | null }, tone: Verdict["tone"], can: StepRights, batch: { waiting: number } | null = null): NextStep[] {
  if (tone !== "right" && tone !== "check") return [];
  if (can.playing && can.work && inRobotOf(part) > 0) return [{ kind: "broke" }];
  const status = computeStatus(part);
  const home = organiseState(part) === "todo" ? homeOf(part) : null;
  const putAway: NextStep | null = can.work && home ? { kind: "putAway", place: home } : null;
  const made = part.classification !== "cots" && !areaOf(part);
  const steps: (NextStep | null)[] = [];
  if (status === READY_FOR_QA) steps.push(can.review ? { kind: "qa" } : null, putAway);
  else if (made && can.make && part.qaHeld && computeStatus({ ...part, qaHeld: false }) === READY_FOR_QA) steps.push({ kind: "toQa" }, { kind: "toPost" });
  else if (made && status === POST) steps.push(can.make ? { kind: "postDone" } : null, putAway);
  else if (made && can.make && isWaiting(part) && (!batch || batch.waiting > 0)) steps.push({ kind: "take", bare: !batch && !stockOf(part) }, putAway);
  else if (made && can.make && (AT_MACHINE.includes(status) || isSentBackStatus(part))) {
    const c = fabCounts(part);
    if (c.current && !c.gate) {
      const left = statusQuantity(part) - c.made;
      steps.push({ kind: "addOne" }, putAway ?? (left > 1 ? { kind: "allMade", left } : null));
    } else steps.push(putAway);
  } else steps.push(putAway);
  return steps.filter((s): s is NextStep => !!s).slice(0, 2);
}
