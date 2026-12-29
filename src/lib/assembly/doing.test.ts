import { describe, expect, it } from "vitest";
import type { AssemblyStep } from "@/lib/data/assembly";
import { asksToTakeBack, nextUp, shownDone, TAKE_BACK_MS, ticksWord } from "./doing";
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

it("a page asks for the steps again only when a tick or an edit is new", () => {
  const a = { at: "2027-02-04T10:00:00.000Z", updatedAt: "2027-02-01T10:00:00.000Z" };
  const b = { at: null, updatedAt: "2027-02-02T10:00:00.000Z" };
  expect(ticksWord([a, b])).toBe(ticksWord([b, a]));
  expect(ticksWord([a, { ...b, at: "2027-02-04T09:00:00.000Z" }])).not.toBe(ticksWord([a, b])); // ticked before the newest
  expect(ticksWord([a, { ...b, updatedAt: "2027-02-05T10:00:00.000Z" }])).not.toBe(ticksWord([a, b]));
});

it("the word moves when somebody starts or leaves a step", () => {
  const a = [{ at: null, updatedAt: "2027-02-01T10:00:00.000Z" }];
  const [noa, ido] = [{ step: "step-one", member: "noa" }, { step: "step-two", member: "ido" }];
  expect(ticksWord(a, [])).toBe(ticksWord(a));
  expect(ticksWord(a, [noa])).not.toBe(ticksWord(a));
  expect(ticksWord(a, [noa, ido])).toBe(ticksWord(a, [ido, noa]));
  expect(ticksWord(a, [{ ...noa, member: "ido" }])).not.toBe(ticksWord(a, [noa]));
});

it("takes this phone's own tick of a moment ago back without a question", () => {
  expect(asksToTakeBack(1000, 1000 + TAKE_BACK_MS)).toBe(false);
  expect(asksToTakeBack(1000, 1001 + TAKE_BACK_MS)).toBe(true);
  expect(asksToTakeBack(undefined, 5)).toBe(true);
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
  it("is one nobody else is on, while there is one", () => {
    const r = ready(true, { after: { state: "now" }, now: { state: "now" } });
    expect(nextUp(steps, r, (s) => s.id === "after")?.id).toBe("now");
    expect(nextUp(steps, r, (s) => s.id !== "wait")?.id).toBe("after");
    expect(nextUp(steps, ready(true, {}), (s) => s.id === "wait")?.id).toBe("after");
  });
});
