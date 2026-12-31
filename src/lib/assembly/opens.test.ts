import { describe, expect, it } from "vitest";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { firstParts, whatOpens } from "./opens";
import { makeReadiness } from "./ready";
import type { Coming, PartStock, Where } from "./stock";
import { makeBook } from "./view";

const A = "0b5c2a4e-1111-4222-8333-944455556666";
const B = "0b5c2a4e-1111-4222-8333-944455557777";
const tick = { by: "Noa", at: "2027-02-04T10:00:00Z" };

let n = 0;
const step = (title: string, partKeys: string[] = [], over: Partial<AssemblyStep> = {}): AssemblyStep => ({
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
  partKeys,
  stepRefs: [],
  camera: null,
  imageKey: null,
  imageUrl: null,
  tick: null,
  ...over,
});
const part = (key: string, st: Partial<PartStock> = {}, over: Partial<AssemblyPart> = {}): AssemblyPart => ({
  key,
  id: `${over.systemId === B ? "B-" : ""}${key}`,
  systemId: A,
  name: key,
  number: null,
  qty: 1,
  sub: null,
  cots: false,
  thumbUrl: null,
  stock: { have: 0, inStock: false, inRobot: 0, made: 0, status: "", where: { kind: "unreleased" }, due: null, item: null, place: null, sent: false, ...st },
  ...over,
});
const comes = (how: Coming["how"], where: Where, copies = 1, more: Partial<Coming> = {}): Partial<PartStock> => ({ where, coming: { copies, how, ...more } });
const here = { have: 1, inStock: true };
const qa = (copies = 1) => comes("qa", { kind: "qa" }, copies);
const cnc = (copies = 1) => comes("made", { kind: "machine", name: "CNC", factory: false }, copies);
const factory = comes("made", { kind: "machine", name: "Zivudim", factory: true });
const order = (vendor: string, due: string | null = null, copies = 1) => ({ ...comes("order", { kind: "route" }, copies, { vendor, order: `${vendor}|${due}` }), due });

function opens(parts: AssemblyPart[], steps: AssemblyStep[]) {
  const data: AssemblyData = {
    systems: [
      { id: A, name: "Arm" },
      { id: B, name: "Base" },
    ],
    parts,
    subs: [{ systemId: A, code: "n1", name: "Gearbox" }],
    steps,
  };
  const book = makeBook(data);
  return whatOpens(book, makeReadiness(book, data));
}
const said = (l: ReturnType<typeof opens>) => l.map((o) => [o.how, o.parts.map((p) => p.part.id), o.steps]);

describe("parts at QA", () => {
  it("takes two parts for one step as a set, and the steps that follow it along", () => {
    const parts = [part("a", qa()), part("b", qa()), part("c", here)];
    expect(said(opens(parts, [step("1", ["a", "b"]), step("2", ["c"]), step("3")]))).toEqual([["qa", ["a", "b"], 3]]);
  });

  it("names what opens a step alone first, and leaves out a part that opens nothing", () => {
    const parts = [part("a", qa()), part("b", qa()), part("c", qa()), part("d", qa()), part("e")];
    const own = { systemId: B };
    const steps = [step("1", ["a", "b"]), step("b1", ["Bc"], own), step("2", ["d", "e"])];
    expect(said(opens([...parts, part("Bc", qa(), own)], steps))).toEqual([["qa", ["B-Bc", "a", "b"], 2]]);
  });

  it("counts no step after one that still can't be built", () => {
    const parts = [part("a"), part("b", qa())];
    expect(opens(parts, [step("1", ["a"]), step("2", ["b"])])).toEqual([]);
    // The one before it can be built, or is.
    expect(said(opens([part("a", here), part("b", qa())], [step("1", ["a"]), step("2", ["b"])]))).toEqual([["qa", ["b"], 1]]);
    expect(said(opens(parts, [step("1", ["a"], { tick }), step("2", ["b"])]))).toEqual([["qa", ["b"], 1]]);
  });

  it("brings no more copies than were released", () => {
    expect(opens([part("a", qa(2), { qty: 3 })], [step("1", ["a"])])).toEqual([]);
    expect(said(opens([part("a", qa(2), { qty: 3 })], [step("1", ["a#x", "a#y"]), step("2", ["a#z"])]))).toEqual([["qa", ["a"], 1]]);
  });

  it("gives new copies to what is built already first", () => {
    const parts = [part("a", { ...qa(3), have: 0 }, { qty: 4 })];
    // Two were built in without being counted here: of three only one is left.
    expect(said(opens(parts, [step("1", ["a#w", "a#x"], { tick }), step("2", ["a#y"]), step("3", ["a#z"])]))).toEqual([["qa", ["a"], 1]]);
  });
});

describe("what comes after QA", () => {
  it("goes from the quickest on: QA, put away, an order, the shop, a factory", () => {
    const own = { systemId: B };
    const pair = (a: Partial<PartStock>, b: Partial<PartStock>) => opens([part("a", a), part("b", b, own)], [step("a", ["a"]), step("b", ["b"], own)]);
    const arrived = comes("arrived", { kind: "arrived" });
    const wcp = order("WCP", "2027-02-12");
    expect(pair(arrived, qa()).map((o) => o.how)).toEqual(["qa", "arrived"]);
    expect(pair(wcp, arrived)).toMatchObject([{ how: "arrived", vendor: null }, { how: "order", vendor: "WCP", due: "2027-02-12" }]);
    expect(said(pair(cnc(), wcp))).toEqual([["order", ["B-b"], 1], ["here", ["a"], 1]]);
    expect(said(pair(factory, cnc()))).toEqual([["here", ["B-b"], 1], ["here", ["a"], 1]]);
  });

  it("puts one order's parts together, and never counts a step twice", () => {
    const own = { systemId: B };
    const parts = [part("q", qa()), part("o1", order("WCP")), part("o2", order("WCP"), own), part("x", order("REV"), own)];
    const steps = [step("1", ["q"]), step("2", ["o1"]), step("b1", ["o2"], own), step("b2", ["x"], own)];
    // Step 2 needs the QA above it too, which is said once. b2 needs both orders: after the first.
    expect(said(opens(parts, steps))).toEqual([
      ["qa", ["q"], 1],
      ["order", ["B-o2", "o1"], 2],
    ]);
  });

  it("says a set of different things when only together they open a step", () => {
    expect(said(opens([part("q", qa()), part("m", cnc())], [step("1", ["q", "m"])]))).toEqual([["here", ["q", "m"], 1]]);
  });

  it("is only the next thing to be done, not the whole way down a column", () => {
    const parts = ["a", "b", "c"].map((k) => part(k, cnc()));
    expect(said(opens(parts, [step("1", ["a"]), step("2", ["b"]), step("3", ["c"])]))).toEqual([["here", ["a"], 1]]);
  });

  it("leaves out what nothing on its way brings", () => {
    expect(opens([part("a"), part("b", { where: { kind: "orderlist" } })], [step("1", ["a"]), step("b", ["b"], { systemId: B })])).toEqual([]);
    expect(opens([part("a", here)], [step("1", ["a"])])).toEqual([]);
    expect(opens([part("a", qa())], [step("1", ["a", "gone"])])).toEqual([]);
  });

  it("four things at once is no one's next thing", () => {
    const parts = ["a", "b", "c", "d"].map((k) => part(k, cnc()));
    expect(opens(parts, [step("1", ["a", "b", "c", "d"])])).toEqual([]);
  });
});

describe("sub-assemblies and shared stock", () => {
  it("builds a sub-assembly on its own bench, and counts its steps, not the step that stands for it", () => {
    const parts = [part("a"), part("g", qa(), { sub: "n1" }), part("h", here)];
    const steps = [step("1", ["a"]), step("sub", [], { kind: "sub", subRef: "n1" }), step("in1", ["g"], { subCode: "n1" }), step("in2", [], { subCode: "n1" })];
    expect(said(opens(parts, steps))).toEqual([["qa", ["g"], 2]]);
  });

  it("holds the steps after a sub-assembly until all of it can be built", () => {
    const parts = [part("g", qa(), { sub: "n1" }), part("g2", cnc(), { sub: "n1" }), part("h", here)];
    const steps = [step("sub", [], { kind: "sub", subRef: "n1" }), step("in1", ["g"], { subCode: "n1" }), step("2", ["h"])];
    // g2 is in no step inside, but the sub-assembly isn't whole without it.
    expect(said(opens(parts, steps))).toEqual([["qa", ["g"], 1], ["here", ["g2"], 1]]);
  });

  it("hands one item's new copies out in build order, whichever system's card they come on", () => {
    const own = { systemId: B };
    const parts = [part("bolt", { ...order("WCP", null, 4), item: "i1" }, { qty: 4 }), part("bolt", { have: 0, item: "i1", where: { kind: "unordered" } }, { ...own, qty: 4 })];
    const [a, b] = [step("a", ["bolt"]), step("b", ["bolt"], own)];
    // Base is built first: it gets the four, on Arm's card.
    const robot = [B, A].map((ref, i) => step(`sys${i}`, [], { systemId: null, kind: "system", systemRef: ref }));
    expect(said(opens(parts, [a, b, ...robot]))).toEqual([["order", ["bolt"], 1]]);
  });
});

it("a folded list shows its first parts", () => {
  const list = opens([part("a", qa()), part("b", qa()), part("m", cnc(), { systemId: B })], [step("1", ["a", "b"]), step("b", ["m"], { systemId: B })]);
  expect(said(firstParts(list, 1))).toEqual([["qa", ["a"], 1]]);
  expect(said(firstParts(list, 3))).toEqual(said(list));
});
