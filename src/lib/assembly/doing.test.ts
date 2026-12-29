import { describe, expect, it } from "vitest";
import type { AssemblyStep } from "@/lib/data/assembly";
import { nextUp, shownDone } from "./doing";
import type { StepReady } from "./ready";

describe("a step's tick on this phone", () => {
  const [before, after, later] = [{}, {}, {}]; // the page, as read each time
  it("shows at once, and till the page is read with it", () => {
    expect(shownDone({ done: true, until: null }, before, false)).toBe(true);
    expect(shownDone({ done: true, until: null }, after, false)).toBe(true); // read for something else meanwhile
    expect(shownDone({ done: true, until: before }, before, false)).toBe(true); // answered, not drawn yet
    expect(shownDone({ done: false, until: before }, before, true)).toBe(false);
  });
  it("gives way when another phone took the step back, or did it", () => {
    expect(shownDone({ done: true, until: after }, later, false)).toBe(false);
    expect(shownDone({ done: false, until: after }, later, true)).toBe(true);
    expect(shownDone(undefined, later, true)).toBe(true);
  });
});

describe("the step to go back to", () => {
  const steps = ["wait", "after", "sub", "now"].map((id) => ({ id }) as AssemblyStep);
  const ready = (known: boolean, now: Record<string, Partial<StepReady>>) => ({ known, step: (s: AssemblyStep) => ({ state: "short", inside: null, ...now[s.id] }) as StepReady });
  it("is the first that can be built, a sub-assembly with a step to build too", () => {
    expect(nextUp(steps, ready(true, { sub: { inside: { now: 1 } }, now: { state: "now" } }))?.id).toBe("sub");
    expect(nextUp(steps, ready(true, { sub: { inside: { now: 0 } }, now: { state: "now" } }))?.id).toBe("now");
  });
  it("is the first left when none can, or nothing is known of the parts", () => {
    expect(nextUp(steps, ready(true, {}))?.id).toBe("wait");
    expect(nextUp(steps, ready(false, { now: { state: "now" } }))?.id).toBe("wait");
    expect(nextUp([], ready(true, {}))).toBeNull();
  });
});
