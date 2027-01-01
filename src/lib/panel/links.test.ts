import { describe, expect, it } from "vitest";
import { branchOf, brokeBetween, changesBetween, circleOf, derivesIn, instancesIn, lineOf, clashes, newDerive, nextName, pairParts, reached, readNamespace, reversed, shortVersion, standing, stepsTo, withMore, joinedName, type DocLinks, type Features, type History, type Link, type Part, type Tab } from "./links";

const link = (x: Partial<Link>): Link => ({ eid: "plates", tab: "plates", featureId: "F1", name: "Derived 1", kind: "derive", did: "base", vid: "v53", srcEid: "bp", ids: [], empty: 0, ...x });
const tab = (eid: string, studio = true): Tab => ({ eid, name: eid, studio, mv: "m" });

// V51 → V52 (main) and V51 → ROBOT A - V1 → V2
const history: History = {
  versions: [
    { id: "v51", name: "V51", parent: "start" },
    { id: "a1", name: "ROBOT A - V1", parent: "v51" },
    { id: "v52", name: "V52", parent: "v51" },
    { id: "a2", name: "ROBOT A - V2 - rollers", parent: "a1" },
    { id: "start", name: "Start", parent: null },
  ],
  workspaces: [
    { id: "wa", name: "ROBOT A", parent: "a2", canDelete: true },
    { id: "main", name: "Main", parent: "v52", canDelete: false },
  ],
};

describe("reading", () => {
  it("tells another document's Derive from a live one, and keeps a pick's several ids", () => {
    expect(readNamespace("dabc::v1::ebp::m9")).toEqual({ did: "abc", vid: "1", eid: "bp" });
    const list: Features = {
      features: [
        { featureId: "F1", featureType: "importDerived", name: "Derived 1", parameters: [{ parameterId: "newUI" }, { parameterId: "partStudio", namespace: "dabc::v1::ebp::m9", partQuery: { btType: "q", queries: [{ btType: "x", deterministicIds: ["A", "B"] }, { btType: "x", deterministicIds: [] }, { btType: "x", deterministicIds: ["A"] }] } }] },
        { featureId: "F2", featureType: "importDerived", name: "From Basepart", parameters: [{ parameterId: "partStudio", namespace: "ehub::m3", partQuery: { btType: "q", queries: [] } }] },
        { featureId: "F3", featureType: "extrude", name: "Extrude 1", parameters: [] },
      ],
    };
    const got = derivesIn({ eid: "plates", name: "plates" }, "me", list);
    expect(got.map((l) => [l.did, l.vid, l.srcEid, l.ids.join(), l.empty])).toEqual([
      ["abc", "1", "bp", "A,B", 1],
      ["me", null, "hub", "", 0],
    ]);
  });
  it("groups an assembly's instances by document and version, and keeps its own tabs apart", () => {
    const i = (id: string, more: object) => ({ id, name: `P ${id} <1>`, type: "Part", ...more });
    const r = instancesIn({ eid: "asm", name: "Final" }, "me", { rootAssembly: { instances: [i("1", { documentId: "me", elementId: "plates", partId: "X" }), i("2", { documentId: "base", elementId: "bp", documentVersion: "v53", partId: "A" }), i("3", { documentId: "base", elementId: "bp", documentVersion: "v53", partId: "B" }), i("4", {})] } });
    expect(r.holds).toEqual(["plates"]);
    expect(r.links).toHaveLength(1);
    expect(r.links[0].ids).toEqual(["A", "B"]);
  });
});

describe("versions", () => {
  it("never offers another branch's version", () => {
    expect(lineOf(history, "wa").map((v) => v.id)).toEqual(["a2", "a1", "v51", "start"]);
    // From before the split: the main branch, unless OrbitParts knows the robot's own.
    expect(branchOf(history, ["v51"], null)[0].id).toBe("v52");
    expect(branchOf(history, ["v51"], "wa")[0].id).toBe("a2");
    expect(standing([link({ vid: "a1" })], history, null).newest?.id).toBe("a2");
    const other = standing([link({ vid: "a1" })], history, "main");
    expect([other.behind.length, other.strays.length]).toEqual([0, 1]);
  });
  it("counts behind a system's committed version only, not past it", () => {
    const s = standing([link({ vid: "a2" }), link({ vid: "v51", eid: "prints" })], history, "wa", "a1");
    expect(s.newest?.id).toBe("a1");
    expect(s.behind.map((l) => l.eid)).toEqual(["prints"]);
    expect(standing([link({ vid: "v51" })], history, "wa").since.map((v) => v.id)).toEqual(["a2", "a1"]);
  });
  it("names the next version on its own branch", () => {
    expect(nextName(lineOf(history, "main"))).toBe("V53");
    expect(nextName(lineOf(history, "wa"))).toBe("ROBOT A - V3");
    expect(nextName(lineOf(history, "main"), "ROBOT B - ")).toBe("ROBOT B - V1"); // just branched
    expect(nextName([])).toBe("V1");
    expect(shortVersion("V57 - back roller aluminum  change")).toBe("V57");
  });
});

describe("moving", () => {
  const links = [link({}), link({ eid: "prints", featureId: "F2", vid: "v58" }), link({ eid: "prints", featureId: "F3" }), link({ eid: "asm", kind: "assembly" }), link({ eid: "top", did: "me", vid: null, srcEid: "plates" })];
  const doc: DocLinks = { did: "me", wid: "w", name: "300", tabs: [tab("asm", false), tab("plates"), tab("prints"), tab("top"), tab("other", false)], links, holds: { asm: ["top"], other: ["else"] } };
  const steps = stepsTo(links.filter((l) => l.vid).map((l) => ({ link: l, to: "v58" })), doc.tabs);
  it("sends each tab once, Part Studios before assemblies, and leaves what's there already", () => {
    expect(steps.map((s) => [s.eid, s.moves.length])).toEqual([["plates", 1], ["prints", 1], ["asm", 1]]);
    expect(reversed(steps[0]).moves[0]).toEqual({ fromReference: { documentId: "base", versionId: "v58", elementId: "bp" }, toReference: { documentId: "base", versionId: "v53", elementId: "bp" } });
  });
  it("finds the Derives an update would bring onto one version, which Onshape fails", () => {
    expect(clashes(steps[0], links)).toEqual([]);
    expect(clashes(steps[1], links).map((l) => l.featureId)).toEqual(["F2", "F3"]);
    // Two source tabs of one document are no clash.
    expect(clashes(steps[1], links.map((l) => (l.featureId === "F2" ? { ...l, srcEid: "bp2" } : l)))).toEqual([]);
  });
  it("checks the tabs that follow as well", () => {
    expect(reached(doc, ["plates"])).toEqual(["asm", "plates", "top"]);
  });
  it("tells new errors and lost parts, not the ones that were there", () => {
    const b = brokeBetween({ eid: "plates", name: "plates" }, { errors: { F1: "Fillet 3" }, parts: ["01A", "Belt", "Belt", "Part 82"] }, { errors: { F1: "Fillet 3", F9: "Hole 2" }, parts: ["Belt", "01A", "Part 29"] });
    expect([b.errors, b.lost, b.before, b.after]).toEqual([["Hole 2"], ["Belt"], 4, 3]);
  });
});

describe("changes", () => {
  const body = (v: number, x = 0, mass = 1) => ({ volume: [v], periphery: [v * 6], principalInertia: [v * mass, v * 2 * mass, v * 3 * mass], mass: [mass], hasMass: true, centroid: [x, 0, 0] });
  const p = (partId: string, name: string, v: number, x = 0, material = "Al", mass = 1): Part => ({ partId, name, material, body: body(v, x, mass) });
  it("follows belts of one name through new ids by where they are", () => {
    const pairs = pairParts([p("A", "Belt", 1, 0.1), p("B", "Belt", 1, 0.2)], [p("B", "Belt", 1, 0.1), p("C", "Belt", 1, 0.2)]);
    expect([pairs.get("A")?.partId, pairs.get("B")?.partId]).toEqual(["B", "C"]);
    expect(changesBetween([p("A", "Belt", 1, 0.1), p("B", "Belt", 1, 0.2)], [p("B", "Belt", 1, 0.1), p("C", "Belt", 1, 0.2)])).toEqual([]);
  });
  it("tells a new shape from a move, a new material, a new name, gone and added", () => {
    const a = [p("1", "01A", 1), p("2", "02A", 2), p("3", "03A", 3), p("4", "04A", 4), p("5", "05A", 5), p("6", "06A", 6 + 1e-9)];
    const b = [p("1", "01A", 1.001), p("2", "02A", 2, 0.005), p("3", "03A", 3, 0, "PLA", 0.4), p("4", "04B", 4), p("7", "07A", 7), p("6", "06A", 6)];
    expect(changesBetween(a, b).map((c) => [c.what, c.name, c.mm ?? c.was])).toEqual([
      ["shape", "01A", undefined],
      ["moved", "02A", 5],
      ["material", "03A", "Al"],
      ["renamed", "04B", "04A"],
      ["removed", "05A", undefined],
      ["added", "07A", undefined],
    ]);
  });
});

describe("taking", () => {
  it("adds only parts a Derive hasn't, and never touches its version", () => {
    const f = { featureId: "F", featureType: "importDerived", name: "x", parameters: [{ parameterId: "partStudio", namespace: "db::vv::ee::mm", partQuery: { btType: "l", queries: [{ btType: "i", queryString: "old", deterministicIds: ["A"] }] } }] };
    expect(withMore(f, { ids: ["A"] })).toBe(f);
    const p = withMore(f, { ids: ["A", "B"] }).parameters[0];
    expect(p.namespace).toBe("db::vv::ee::mm");
    expect(p.partQuery!.queries.map((q) => q.deterministicIds)).toEqual([["A"], ["B"]]);
    expect(newDerive("n", { did: "me", vid: null, eid: "hub", mv: "9" }, { ids: ["A"] }).feature.parameters[0].namespace).toBe("ehub::m9");
  });
  it("joins our own Derives' names, never somebody's", () => {
    expect(joinedName("From 300: plate", "From 300: roller")).toBe("From 300: plate, roller");
    expect(joinedName("Derived 1", "From 300: roller")).toBe("Derived 1");
    expect(joinedName("Basepart: BasePart", "Basepart: BasePart")).toBe("Basepart: BasePart");
  });
  it("names the chain of a circle", () => {
    const edges = [
      { from: "400", to: "bp400" },
      { from: "400", to: "500" },
      { from: "500", to: "300" },
    ];
    expect(circleOf(edges, "300", "400")).toEqual(["300", "400", "500", "300"]);
    expect(circleOf(edges, "400", "300")).toBeNull();
  });
});
