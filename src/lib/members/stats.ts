// What a member did in the app, for their window on Members (Harel, 2027-01-02: "parts made.."). Pure: the
// loader is lib/data/memberStats.ts.
import { atMachine } from "@/lib/fab/batchRun";
import { processesOf, statusQuantity, type StatusInput } from "@/lib/status";

// A batch counts for the member it's in the name of: whoever pressed + may have been someone else.
export type MemberBatch = { id: string; robotId: string; madeBy: string; machine: string; stock: string | null; at: Date; finished: { at: Date; pieces: number } | null; parts: StatusInput[] };
export type RecentBatch = { id: string; robotId: string; machine: string; stock: string | null; at: string; pieces: number; done: boolean };
export type MemberStats = {
  made: number;
  batches: number; // the finished ones
  weeks: number[]; // pieces a week, the oldest first, this week last
  machines: { id: string; pieces: number }[];
  recent: RecentBatch[];
  steps: number;
  qa: number;
  released: number;
};

export const WEEKS = 12;
const WEEK_MS = 7 * 86_400_000;
const RECENT = 6;

// How many of a part's pieces are made at this machine.
export function madeAt(part: StatusInput, machine: string): number {
  if (atMachine(part, machine).at === "made") return statusQuantity(part);
  return Math.min(statusQuantity(part), processesOf(part).find((p) => p.machine === machine)?.done ?? 0);
}

// The pieces of a batch: as saved when it finished (a part that went on to its next machine has left it),
// else what its parts count now.
export const piecesOf = (b: MemberBatch) => b.finished?.pieces || b.parts.reduce((n, p) => n + madeAt(p, b.machine), 0);

export function statsOf(batches: MemberBatch[], extra: Pick<MemberStats, "steps" | "qa" | "released">, now: Date): MemberStats {
  const weeks = new Array<number>(WEEKS).fill(0);
  const machines = new Map<string, number>();
  const rows: RecentBatch[] = [];
  let made = 0;
  let finished = 0;
  for (const b of batches) {
    const pieces = piecesOf(b);
    const done = !!b.finished || (b.parts.length > 0 && b.parts.every((p) => atMachine(p, b.machine).at === "made"));
    const at = b.finished?.at ?? b.at;
    made += pieces;
    if (done) finished++;
    if (pieces) machines.set(b.machine, (machines.get(b.machine) ?? 0) + pieces);
    const ago = Math.floor((now.getTime() - at.getTime()) / WEEK_MS);
    if (ago >= 0 && ago < WEEKS) weeks[WEEKS - 1 - ago] += pieces;
    rows.push({ id: b.id, robotId: b.robotId, machine: b.machine, stock: b.stock, at: at.toISOString(), pieces, done });
  }
  return {
    made,
    batches: finished,
    weeks,
    machines: [...machines].map(([id, pieces]) => ({ id, pieces })).sort((a, b) => b.pieces - a.pieces),
    recent: rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, RECENT),
    ...extra,
  };
}
