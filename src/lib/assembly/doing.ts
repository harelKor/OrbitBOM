// What a phone at the bench shows as done, and which step it leads to next. Pure.
import type { AssemblyStep } from "@/lib/data/assembly";
import type { Readiness } from "./ready";

// A tick made on this phone, shown before the server answers. `until`: the page as read when it
// answered; null while it hasn't.
export type OwnTick = { done: boolean; until: unknown };

// This phone's own tick counts only till the page is read again: kept longer, a step another phone took
// back stayed green here for the whole visit.
export const shownDone = (own: OwnTick | undefined, page: unknown, ticked: boolean) => (own && (own.until === null || own.until === page) ? own.done : ticked);

// The steps' ticks and edits in one short word, the same from the page's data and from the server
// (api/robots/<id>/assembly/ticks): how many steps and ticks, the newest tick and the newest edit.
export function ticksWord(steps: readonly { at: string | null; updatedAt: string }[]): string {
  const newest = (list: string[]) => list.reduce((a, b) => (b > a ? b : a), "");
  const ticks = steps.flatMap((s) => s.at ?? []);
  return [steps.length, ticks.length, newest(ticks), newest(steps.map((s) => s.updatedAt))].join("|");
}

export const clock = () => Date.now(); // read on a press, never while drawing

// Taking a tick back is asked about, but for this phone's own of a moment ago, a mis-tap (Harel, 2026-12-29).
export const TAKE_BACK_MS = 10 * 60_000;
export const asksToTakeBack = (tickedHereAt: number | undefined, now: number) => tickedHereAt === undefined || now - tickedHereAt > TAKE_BACK_MS;

// Of the steps still to do, the first that can be built now (or has a step inside that can); when
// none can, or the parts came without their stock, just the first.
export function nextUp(left: readonly AssemblyStep[], ready: Pick<Readiness, "known" | "step">): AssemblyStep | null {
  const can = (s: AssemblyStep) => {
    const r = ready.step(s);
    return r.state === "now" || !!r.inside?.now;
  };
  return (ready.known && left.find(can)) || left[0] || null;
}
