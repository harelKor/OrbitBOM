// How many pieces of each part a batch still has to make: the one rule its Auto Layout, Layout DXF,
// All DXF, zip, Onshape layout and "Which sheet?" share. Pure.
//
// A batch keeps its parts after they're made. When QA sends some back (a few pieces failed, or a part
// is made again from zero), the batch has work again, but only for those: the parts already made at
// its machine have nothing left to make in it and drop out, and a part made again counts only the
// pieces that failed (piecesToMake). Without a part sent back the amounts stay as they were, so a
// layout saved while the batch is being cut still fits it.
// A remake as a batch of its own would make this simpler (later); this rule doesn't stand in its way.

import { isSentBackStatus } from "@/lib/fab";
import { piecesToMake } from "@/lib/qa/fail";
import { computeStatus, type StatusInput } from "@/lib/status";
import { atMachine } from "./batchRun";

// The part's newest QA when it failed (lastQaFails in qa/qa.ts): `pieces` = how many failed, null when all did.
export type OpenFail = { pieces: { failed: number } | null };

// Being made again after QA: its newest QA failed and it hasn't been approved since, or it was sent
// back from the status menu.
export const sentBack = (part: StatusInput, fail: OpenFail | undefined) => isSentBackStatus(part) || (!!fail && computeStatus(part) !== "In Stock");

// `machine`: the batch's (null for an old group with none: nothing drops out). 0 = nothing left to make.
export function batchPieces<P extends StatusInput & { id: string }>(machine: string | null, parts: readonly P[], fails: ReadonlyMap<string, OpenFail>): Map<string, number> {
  const back = new Set(parts.filter((p) => sentBack(p, fails.get(p.id))).map((p) => p.id));
  const done = (p: P) => !!machine && back.size > 0 && !back.has(p.id) && atMachine(p, machine).at === "made";
  return new Map(parts.map((p) => [p.id, done(p) ? 0 : piecesToMake(p, fails.get(p.id)?.pieces)]));
}
