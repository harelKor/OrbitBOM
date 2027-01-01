import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { ROBOT } from "./groups";
import { blockingParts, byWhere, makeReadiness, whereText } from "./ready";
import type { PartStock, Where } from "./stock";
import { makeBook } from "./view";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const B = "0b5c2a4e-1111-4222-8333-944455557777";
const CNC: Where = { kind: "machine", name: "CNC", factory: false };
const tick = { by: "Noa", at: "2027-02-04T10:00:00Z" };

let n = 0;
const step = (title: string, over: Partial<AssemblyStep> = {}): AssemblyStep => ({
  id: `step-${title}`,
  systemId: A,
  subCode: null,
  position: n++,
  kind: "step",
  subRef: null,
  systemRef: null,
  title,
  body: "",
  critical: false,
  partKeys: [],
  stepRefs: [],
  camera: null,
  imageKey: null,
  imageUrl: null,
  tick: null,
  ...over,
});
const stock = (have: number, over: Partial<PartStock> = {}): PartStock => ({ have, inStock: true, inRobot: 0, made: 0, status: "In Stock", where: CNC, due: null, item: null, place: null, sent: false, ...over });
const part = (key: string, qty: number, st: PartStock, over: Partial<AssemblyPart> = {}): AssemblyPart => ({
  key,
  id: `${over.systemId ?? A}-${key}`,
  systemId: A,
  name: key,
  number: null,
  qty,
  sub: null,
  cots: false,
  thumbUrl: null,
  stock: st,
  ...over,
});

function ready(parts: AssemblyPart[], steps: AssemblyStep[]) {
  const data: AssemblyData = {
    systems: [
      { id: A, name: "Arm" },
      { id: B, name: "Base" },
    ],
    parts,
    subs: [{ systemId: A, code: "n1", name: "Gearbox" }],
    steps,
  };
  return makeReadiness(makeBook(data), data);
}
const own = { systemId: A, sub: null };
const titles = (l: { step: AssemblyStep }[]) => l.map((x) => x.step.title);

describe("a step", () => {
  it("is ready with all of its parts here, and waits for the ones that aren't", () => {
    const s1 = step("1", { partKeys: ["plate"] });
    const s2 = step("2", { partKeys: ["shaft", "plate2"] });
    const r = ready([part("plate", 2, stock(2)), part("shaft", 1, stock(0)), part("plate2", 1, stock(1))], [s1, s2]);
    expect(r.step(s1).state).toBe("now");
    expect(r.step(s2).state).toBe("waiting");
    expect(r.step(s2).short.map((x) => [x.part.key, x.short, x.where])).toEqual([["shaft", 1, CNC]]);
  });

  it("is held by an earlier step that can't be built, and says which", () => {
    const [s1, s2, s3] = [step("1", { partKeys: ["a"] }), step("2", { partKeys: ["b"] }), step("3", { partKeys: ["c"] })];
    const r = ready([part("a", 1, stock(1)), part("b", 1, stock(0)), part("c", 1, stock(1))], [s1, s2, s3]);
    expect(r.step(s3)).toMatchObject({ state: "after", after: { title: "2" } });
    const p = r.place(own);
    expect(titles(p.now)).toEqual(["1"]);
    expect(p.after.map((s) => s.title)).toEqual(["3"]);
    expect(p.waiting.map((s) => s.title)).toEqual(["2"]);
  });

  it("can follow right after steps that can be built", () => {
    const [s1, s2] = [step("1", { partKeys: ["a"] }), step("Check square")];
    expect(titles(ready([part("a", 1, stock(1))], [s1, s2]).place(own).now)).toEqual(["1", "Check square"]);
  });

  it("is never ready with a part that left CAD", () => {
    const s = step("1", { partKeys: ["a", "gone"] });
    expect(ready([part("a", 1, stock(1))], [s]).step(s)).toMatchObject({ state: "gone", gone: 1 });
  });

  it("never waits once ticked, and says when one of its parts is being made again", () => {
    const s = step("1", { partKeys: ["a", "b"], tick });
    const r = ready([part("a", 1, stock(0, { where: { kind: "remade" } })), part("b", 1, stock(0))], [s]);
    expect(r.step(s)).toMatchObject({ state: "done", remade: 1 });
    expect(r.step(s).short).toEqual([]);
  });
});

describe("copies", () => {
  it("says what CAD added since a step was ticked, and offers it once it's here", () => {
    const amounts = [{ at: "2027-02-05T10:00:00Z", was: 2 }];
    const at = (over: Partial<PartStock>, x: Partial<AssemblyPart> = {}, items = ["plate"]) => {
      const s = step("grown", { partKeys: items, tick });
      const r = ready([part("plate", 4, stock(2, { inRobot: 2, inStock: false, ...over }), { amounts, ...x })], [s]);
      return { more: r.step(s).more, now: r.place(own).now.map((n) => n.more), state: r.step(s).state };
    };
    expect(at({})).toEqual({ more: { copies: 2, here: false }, now: [], state: "done" });
    expect(at({ have: 4, inStock: true })).toEqual({ more: { copies: 2, here: true }, now: [2], state: "done" });
    expect(at({ have: 4, inRobot: 4 }).more).toBeNull(); // put in
    expect(at({}, { amounts: [{ at: "2027-02-03T10:00:00Z", was: 2 }] }).more).toBeNull(); // before the tick
    expect(at({}, {}, ["plate#n1"]).more).toBeNull(); // one copy: it holds what it held
  });

  it("counts a single copy as one, and the whole part as the rest", () => {
    const s1 = step("1", { partKeys: ["bolt#x"] });
    const s2 = step("2", { partKeys: ["bolt"] });
    const s3 = step("3", { partKeys: ["bolt#y"] });
    const r = ready([part("bolt", 8, stock(8))], [s1, s2, s3]);
    expect([s1, s2, s3].map((s) => r.step(s).needs[0].copies)).toEqual([1, 6, 1]);
  });

  it("counts copies named by two steps once, in the earlier one", () => {
    const s1 = step("1", { partKeys: ["plate", "bolt#x"] });
    const s2 = step("2", { partKeys: ["plate", "bolt#x"], stepRefs: [s1.id] });
    const r = ready([part("plate", 2, stock(0)), part("bolt", 4, stock(4))], [s1, s2]);
    expect(r.step(s1).needs).toHaveLength(2);
    expect(r.step(s2).needs).toEqual([]);
  });

  it("gives the few that are here to the earlier step, and says so", () => {
    const s1 = step("1", { partKeys: ["bolt#a", "bolt#b", "bolt#c", "bolt#d"] });
    const s2 = step("2", { partKeys: ["bolt"] });
    const r = ready([part("bolt", 8, stock(5))], [s1, s2]);
    expect(r.step(s1).state).toBe("now");
    expect(r.step(s2).short[0]).toMatchObject({ copies: 4, here: 1, short: 3, kept: { copies: 3, step: { title: "1" } } });
  });

  it("lets a ticked step keep what it used, wherever it stands", () => {
    const s1 = step("1", { partKeys: ["bolt#a", "bolt#b"] });
    const s2 = step("2", { partKeys: ["bolt"], tick });
    const r = ready([part("bolt", 4, stock(3))], [s1, s2]);
    expect(r.step(s1).short[0]).toMatchObject({ here: 1, short: 1, kept: null });
  });

  it("shares one item's stock between the robot's systems in build order", () => {
    const item = { item: "i1", where: { kind: "route" } as Where };
    const a = step("a", { partKeys: ["bolt"] });
    const b = step("b", { systemId: B, partKeys: ["bolt"] });
    const parts = [part("bolt", 4, stock(4, item)), part("bolt", 4, stock(1, item), { systemId: B })];
    const robot = [B, A].map((ref, i) => step(`sys${i}`, { systemId: null, kind: "system", systemRef: ref }));
    const r = ready(parts, [a, b, ...robot]);
    expect(r.step(b).state).toBe("now");
    // A's own card is covered: the missing ones are B's, on order.
    expect(r.step(a).short[0]).toMatchObject({ here: 1, short: 3, where: { kind: "route" }, kept: { step: { title: "b" } } });
  });

  it("gives a step of the robot what no system's step uses", () => {
    const a = step("a", { partKeys: ["bolt"] });
    const join = step("join", { systemId: null, partKeys: ["bolt"] });
    const r = ready([part("bolt", 4, stock(4)), part("bolt", 2, stock(0), { systemId: B })], [a, join]);
    expect(r.step(join).needs.map((x) => [x.part.systemId, x.copies])).toEqual([[B, 2]]);
  });
});

describe("sub-assembly and system steps", () => {
  const sub = step("", { id: "sub", kind: "sub", subRef: "n1" });
  const gears = [part("g1", 1, stock(1), { sub: "n1" }), part("g2", 1, stock(0), { sub: "n1" }), part("g3", 1, stock(0), { sub: "n1" })];

  it("adds up the steps inside and the parts none of them holds", () => {
    const i1 = step("in1", { subCode: "n1", partKeys: ["g1"] });
    const i2 = step("in2", { subCode: "n1", partKeys: ["g2"] });
    const r = ready(gears, [sub, i1, i2]);
    expect(r.step(sub)).toMatchObject({ state: "waiting", inside: { now: 1 } });
    expect(r.step(sub).short.map((x) => x.part.key)).toEqual(["g2", "g3"]);
  });

  it("isn't held by the steps before it, and its own steps show as ones to build now", () => {
    const first = step("first", { partKeys: ["x"], position: -1 });
    const i1 = step("in1", { subCode: "n1", partKeys: ["g1"] });
    const r = ready([part("x", 1, stock(0)), ...gears], [first, sub, i1]);
    expect(titles(r.place(own).now)).toEqual(["in1"]);
    expect(titles(r.place(ROBOT).now)).toEqual(["in1"]);
  });

  it("with nothing written inside needs all of its parts", () => {
    const r = ready(gears, [sub]);
    expect(r.step(sub)).toMatchObject({ state: "waiting", inside: null });
    expect(r.step(sub).needs).toHaveLength(3);
    expect(ready([gears[0]], [sub]).step(sub).state).toBe("now");
  });

  it("answers the wiring question: a robot step with no parts waits for the systems before it", () => {
    const a = step("a", { partKeys: ["g1", "g2", "g3"] });
    const sys = step("", { id: "sys", systemId: null, kind: "system", systemRef: A });
    const wiring = step("Wiring", { systemId: null });
    const r = ready(gears.map((g) => ({ ...g, sub: null })), [a, sys, wiring]);
    expect(r.step(wiring)).toMatchObject({ state: "after", after: { id: "sys" } });
  });
});

describe("blockingParts", () => {
  it("counts the steps each part holds up, and those it alone holds up", () => {
    const steps = [step("1", { partKeys: ["a#x", "b"] }), step("2", { partKeys: ["a"] }), step("3", { partKeys: ["c"], tick })];
    const out = blockingParts(ready([part("a", 3, stock(0)), part("b", 1, stock(0)), part("c", 1, stock(0)), part("loose", 1, stock(0))], steps));
    expect(Object.fromEntries(out)).toEqual({
      [`${A}-a`]: { copies: 3, steps: 2, lastFor: 1, first: 0 },
      [`${A}-b`]: { copies: 1, steps: 1, lastFor: 0, first: 0 },
    });
  });
});

describe("byWhere", () => {
  const route = (due: string | null) => stock(0, { where: { kind: "route" }, due });
  const go = (d: string | null, today?: string) => {
    const s = step("1", { partKeys: ["a", "b", "c"] });
    return byWhere(ready([part("a", 1, stock(0)), part("b", 1, route("2027-02-12")), part("c", 1, route(d))], [s]).step(s).short, today);
  };
  it("groups the missing parts, with a date only when every one has it", () => {
    expect(go("2027-02-10").map((g) => [g.needs.length, whereText(g.where), g.due])).toEqual([
      [2, "on order", "2027-02-12"],
      [1, "at the CNC", null],
    ]);
    expect(go(null)[0].due).toBeNull();
  });

  it("shows an order that is late before the ones still to come", () => {
    expect(go("2027-02-01", "2027-02-05")[0].due).toBe("2027-02-01");
    expect(go(null, "2027-02-20")[0].due).toBe("2027-02-12");
  });
});

// Harel, 2027-01-01: what a step needs, not its place in the list, says whether it can start.
describe("steps that say what they need", () => {
  const four = (needs: (string[] | null)[], done: string[] = [], late: string[] = []) => {
    const names = ["a", "b", "c", "d"];
    const steps = names.map((x, i) => step(x, { partKeys: [x], needs: needs[i]?.map((y) => `step-${y}`) ?? null, tick: done.includes(x) ? tick : null }));
    const r = ready(names.map((x) => part(x, 1, stock(late.includes(x) ? 0 : 1))), steps);
    return { r, states: steps.map((s) => r.step(s).state), steps };
  };
  it("waits for those steps only", () => {
    const { r, states, steps } = four([[], ["a"], [], ["b", "c"]]);
    expect(states).toEqual(["now", "after", "now", "after"]);
    expect(r.step(steps[1]).after?.title).toBe("a");
    expect(r.step(steps[3]).before.map((s) => s.title)).toEqual(["b", "c"]);
    expect(r.place(own).now.map((x) => x.n)).toEqual([1, 3]);
    expect(r.place(own).soon.map((x) => x.n)).toEqual([2, 4]);
  });
  it("isn't held by a missing part of a step it doesn't need", () => {
    expect(four([[], ["a"], [], ["c"]], [], ["a"]).states).toEqual(["waiting", "after", "now", "after"]);
    expect(four([[], ["a"], [], ["c"]], ["c"], ["a"]).states).toEqual(["waiting", "after", "done", "now"]);
  });
  it("goes by the list where nobody said, and forgets a step that is gone", () => {
    expect(four([null, null, null, ["z"]], [], ["b"]).states).toEqual(["now", "waiting", "after", "now"]);
  });
});
