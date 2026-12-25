// What past batches say about the work waiting (plan/fab-time-estimates.md). Pure maths, for Claude's
// get_fab_work: minutes per unit of work from the timed batches, as a range, never one sure number.
import { COUNT_FROM, ENOUGH, FAR_OFF, LAST, MIN_MINUTES, ONE_OF } from "@/config/fabTimes";
import { shopDay } from "./batchRun";

// A batch's work. "cut": metres cut × mm thick (plates), so a metre through 6 mm is two through 3 mm.
export type Work = { unit: "cut" | "pieces"; amount: number };
export type TimedBatch = {
  id: string;
  machine: string;
  startedAt: Date | null;
  finishedAt: Date | null;
  minutes: number | null; // given by a member; wins over the clock
  leftOut: boolean; // a member said not to learn from it
  work: Work | null;
};
export type Judged = TimedBatch & { took: number | null; cutShort: boolean; why: string | null }; // why: not learned from

const MIN = 60_000;

// How long each batch took, and why it isn't one to learn from (null when it is).
export function judge(batches: TimedBatch[]): Judged[] {
  return batches.map((b) => {
    const out = (took: number | null, why: string | null, cutShort = false): Judged => ({ ...b, took, cutShort, why });
    if (b.minutes != null) return out(b.minutes, b.leftOut ? "left out by a member" : b.work ? null : "its parts couldn't be measured");
    if (!b.startedAt || !b.finishedAt) return out(null, b.startedAt ? "not finished" : "no start");
    // The next batch on a machine there is one of: this one was off it by then.
    const next = ONE_OF.includes(b.machine)
      ? Math.min(...batches.filter((o) => o.id !== b.id && o.machine === b.machine && o.startedAt && o.startedAt > b.startedAt!).map((o) => o.startedAt!.getTime()))
      : Infinity;
    const cutShort = next < b.finishedAt.getTime();
    const end = new Date(Math.min(next, b.finishedAt.getTime()));
    const took = (end.getTime() - b.startedAt.getTime()) / MIN;
    const why = b.leftOut
      ? "left out by a member"
      : b.startedAt < new Date(COUNT_FROM)
        ? "before kickoff (test data)"
        : shopDay(b.startedAt) !== shopDay(end)
          ? "finished on another day"
          : took < MIN_MINUTES
            ? "started and finished within 2 minutes"
            : b.work
              ? null
              : "its parts couldn't be measured";
    return out(took, why, cutShort);
  });
}

const sorted = (xs: number[]) => [...xs].sort((a, b) => a - b);
function median(xs: number[]): number {
  const s = sorted(xs);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export type Rate = {
  unit: Work["unit"];
  batches: number; // learned from
  farOff: string[]; // left out for being too far from the rest
  enough: boolean;
  low: number; // minutes per unit
  middle: number;
  high: number;
  // Each batch predicted from the others: how far off the middle was (median, 0.2 = 20%).
  typicalMiss: number | null;
};

// The machine's pace for one kind of work, from its newest good batches; null when it has none.
export function rateOf(judged: Judged[], machine: string, unit: Work["unit"]): Rate | null {
  const good = judged
    .filter((b) => b.machine === machine && !b.why && b.took && b.work?.unit === unit && b.work.amount > 0)
    .sort((a, b) => (b.finishedAt?.getTime() ?? 0) - (a.finishedAt?.getTime() ?? 0))
    .slice(0, LAST)
    .map((b) => ({ id: b.id, per: b.took! / b.work!.amount }));
  if (!good.length) return null;
  const mid = median(good.map((g) => g.per));
  const kept = good.filter((g) => g.per <= mid * FAR_OFF && g.per >= mid / FAR_OFF);
  const per = sorted(kept.map((g) => g.per));
  // With two that disagree by more than that, neither is near the middle.
  if (!per.length) return null;
  const trim = Math.floor(per.length / 10);
  const misses = per.length >= 3 ? per.map((x, i) => Math.abs(median(per.filter((_, j) => j !== i)) / x - 1)) : [];
  return {
    unit,
    batches: per.length,
    farOff: good.filter((g) => !kept.includes(g)).map((g) => g.id),
    enough: per.length >= ENOUGH,
    low: per[trim],
    middle: median(per),
    high: per[per.length - 1 - trim],
    typicalMiss: misses.length ? median(misses) : null,
  };
}

export const minutesFor = (rate: Rate, amount: number) => ({ low: rate.low * amount, middle: rate.middle * amount, high: rate.high * amount });
