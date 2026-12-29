// What a phone at the bench shows as done, and which step it leads to next. Pure.
import type { AssemblyStep } from "@/lib/data/assembly";
import type { Readiness } from "./ready";

// A tick made on this phone, shown before the server answers. `until`: the page as read when it
// answered; null while it hasn't.
export type OwnTick = { done: boolean; until: unknown };

// This phone's own tick counts only till the page is read again: kept longer, a step another phone took
// back stayed green here for the whole visit.
export const shownDone = (own: OwnTick | undefined, page: unknown, ticked: boolean) => (own && (own.until === null || own.until === page) ? own.done : ticked);

// Of the steps still to do, the first that can be built now (or has a step inside that can); when
// none can, or the parts came without their stock, just the first.
export function nextUp(left: readonly AssemblyStep[], ready: Pick<Readiness, "known" | "step">): AssemblyStep | null {
  const can = (s: AssemblyStep) => {
    const r = ready.step(s);
    return r.state === "now" || !!r.inside?.now;
  };
  return (ready.known && left.find(can)) || left[0] || null;
}
