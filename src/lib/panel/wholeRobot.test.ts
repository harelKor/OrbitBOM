import { describe, expect, it } from "vitest";
import type { AssemblyDefinition } from "@/lib/model/assembly";
import { AT_ORIGIN, askAbout, canInsert, canUpdate, changesOf, groupWith, homeward, groupsOf, insertOf, newlyBroken, outOfPlace, overlapsBetween, reversed, rowsOf, stillThere, sumUp, todoOf, updatesOf, type AsmFeatures, type RobotSystem } from "./wholeRobot";

const at = (mm: number) => AT_ORIGIN.map((x, i) => (i === 3 ? mm / 1000 : x));
const V = (label: string, day: number, mv = `m-${label}`) => ({ label, at: `2027-01-0${day}T10:00:00Z`, mv });
const system = (name: string, more: Partial<RobotSystem> = {}): RobotSystem => ({
  id: name,
  name,
  final: { did: `d${name}`, eid: "asm" },
  studio: false,
  basepart: { did: `d${name}`, eid: "base" },
  branch: { wid: "wA", prefix: "ROBOT A - " },
  newest: { versionId: "v3", label: "V3", at: V("V3", 3).at },
  known: { v1: V("V1", 1), v3: V("V3", 3) },
  ...more,
});
type In = { s: string; v?: string; t?: number[]; eid?: string; id?: string; fixed?: boolean };
const robot = (list: In[], features: NonNullable<AssemblyDefinition["rootAssembly"]>["features"] = []): AssemblyDefinition => ({
  rootAssembly: {
    instances: list.map((i) => ({ id: i.id ?? `i${i.s}`, name: `${i.s} <1>`, type: "Assembly", documentId: `d${i.s}`, elementId: i.eid ?? "asm", ...(i.v ? { documentVersion: i.v } : {}) })),
    occurrences: list.map((i) => ({ path: [i.id ?? `i${i.s}`], transform: i.t ?? AT_ORIGIN, fixed: !!i.fixed })),
    features,
  },
  subAssemblies: [],
});
const one = (s: RobotSystem, def: AssemblyDefinition, h?: Parameters<typeof rowsOf>[2]) => rowsOf([s], def, h)[0];

describe("what stands in the robot", () => {
  it("tells older, newest, out, dragged and unfinished apart", () => {
    const s = system("300");
    expect(one(s, robot([{ s: "300", v: "v1" }]))).toMatchObject({ state: "older", at: "V1" });
    expect(one(s, robot([{ s: "300", v: "v3", t: at(5) }]))).toMatchObject({ state: "current", copies: [{ away: true }] });
    expect(one(s, robot([])).state).toBe("out");
    expect(one(s, robot([{ s: "300", eid: "base", v: "v1" }])).state).toBe("basepart");
    expect(one(s, robot([{ s: "300" }])).state).toBe("live");
    expect(one(system("300", { newest: null, known: {} }), robot([])).state).toBe("no-cad");
  });

  it("a BOM release of the same CAD is no newer version", () => {
    const s = system("300", { known: { v3: V("V3", 3, "same"), v4: V("V3 BOM release", 4, "same") } });
    expect(one(s, robot([{ s: "300", v: "v4" }])).state).toBe("current");
  });

  it("never takes Robot B's version for Robot A's", () => {
    const s = system("300");
    const def = robot([{ s: "300", v: "b9" }]);
    expect(askAbout([s], def)).toEqual(["d300"]);
    const history = { versions: [{ id: "v1", name: "V1", createdAt: V("", 1).at }, { id: "v3", name: "ROBOT A - V3", parent: "v1", createdAt: V("", 3).at }, { id: "v5", name: "ROBOT A - V5", parent: "v3", createdAt: V("", 5).at }, { id: "b9", name: "ROBOT B - V9", parent: "v1", createdAt: V("", 9).at }], workspaces: [{ id: "wA", name: "Robot A", parent: "v5" }, { id: "wB", name: "Main", parent: "b9" }] };
    const h = new Map([["d300", history]]);
    const other = one(s, def, h);
    expect(other).toMatchObject({ state: "other", at: "ROBOT B - V9" });
    expect(updatesOf([other])[0].toReference.versionId).toBe("v3");
    // Made after the last Update CAD: nothing offers to move it back.
    const ahead = one(s, robot([{ s: "300", v: "v5" }]), h);
    expect([ahead.state, canUpdate(ahead)]).toEqual(["newer", false]);
    expect(one(s, def).state).toBe("unknown");
  });

  it("two copies at different versions can't be updated, as Put back couldn't tell them apart", () => {
    const row = one(system("300"), robot([{ s: "300", v: "v1" }, { s: "300", v: "v3", id: "second" }]));
    expect([row.state, canUpdate(row)]).toEqual(["mixed", false]);
  });
});

describe("what's sent", () => {
  const systems = [system("300"), system("400"), system("500"), system("600", { studio: true })];
  const def = robot([{ s: "300", v: "v1" }, { s: "400" }]);
  const rows = rowsOf(systems, def);

  it("updates in place and back, a live one back to live", () => {
    const moves = updatesOf(rows);
    expect(moves).toEqual([
      { fromReference: { documentId: "d300", elementId: "asm", versionId: "v1" }, toReference: { documentId: "d300", elementId: "asm", versionId: "v3" } },
      { fromReference: { documentId: "d400", elementId: "asm" }, toReference: { documentId: "d400", elementId: "asm", versionId: "v3" } },
    ]);
    expect(reversed(moves)[1].toReference).toEqual({ documentId: "d400", elementId: "asm" });
    const undo = { at: "", what: "", moves, inserted: [], group: false, placed: [] };
    expect(stillThere(undo, robot([{ s: "300", v: "v3" }, { s: "400", v: "v3" }]))).toBe(true);
    expect(stillThere(undo, robot([{ s: "300", v: "v7" }, { s: "400", v: "v3" }]))).toBe(false); // somebody updated it since
  });

  it("inserts only whole assemblies that aren't in yet, at the origin", () => {
    expect(rows.filter(canInsert).map((r) => r.system.name)).toEqual(["500"]);
    expect(insertOf(rows).transformGroups).toEqual([{ transform: AT_ORIGIN, instances: [{ documentId: "d500", elementId: "asm", versionId: "v3", isAssembly: true, isWholePartStudio: false }] }]);
  });

  it("the strip has what to update and what to insert, the page every system once", () => {
    const todo = todoOf(rows);
    expect([todo.update, todo.insert].map((l) => l.map((r) => r.system.name))).toEqual([["300"], [rows.find(canInsert)!.system.name]]);
    expect(sumUp(todo)).toBe("1 system to update, 1 not in");
    expect(sumUp({ update: [], insert: todo.insert })).toBe("1 system isn't in the robot");
    const g = groupsOf(rows);
    expect([...g.update, ...g.insert, ...g.fine, ...g.rest].map((r) => r.system.id).sort()).toEqual(rows.map((r) => r.system.id).sort());
    expect(groupsOf(rowsOf([system("300")], robot([{ s: "300", v: "v3" }]))).fine).toHaveLength(1);
  });
});

describe("the group", () => {
  const systems = ["300", "400", "500"].map((n) => system(n));
  const fastened = (a: string, b?: string, mateType = "FASTENED") => ({ featureType: "mate", featureData: { mateType, matedEntities: [{ matedOccurrence: [a] }, { matedOccurrence: b ? [b] : [] }] } });
  const group = (ids: string[]): AsmFeatures => ({ features: [{ featureId: "g", featureType: "mateGroup", name: "Systems", parameters: [{ parameterId: "occurrencesQuery", queries: ids.map((id) => ({ path: [id] })) }] }] });

  it("goes with what's fastened to the robot, and never locks a system that moves", () => {
    const def = robot([{ s: "300", v: "v1" }, { s: "400", v: "v1" }, { s: "500", v: "v1" }], [fastened("i300"), fastened("i400", "i300", "REVOLUTE")]);
    expect(groupWith(rowsOf(systems, def), def, {}, ["new"])).toEqual(["i300", "new"]);
  });
  it("with nothing held, takes the ones at the origin with no mates; a group there is, is kept", () => {
    const def = robot([{ s: "300", v: "v1" }, { s: "400", v: "v1", t: at(40) }, { s: "500", v: "v1" }]);
    expect(groupWith(rowsOf(systems, def), def, {}, ["new"])).toEqual(["i300", "i500", "new"]);
    expect(groupWith(rowsOf(systems, def), def, group(["i400"]), ["new"])).toEqual(["i400", "new"]);
  });
  it("only mates this change broke count", () => {
    const list = (a: string, b: string): AsmFeatures => ({ features: [{ featureId: "1", featureType: "mate", name: "Fastened 1" }, { featureId: "2", featureType: "mate", name: "Fastened 2" }], featureStates: { 1: { featureStatus: a }, 2: { featureStatus: b } } });
    expect(newlyBroken(list("ERROR", "OK"), list("ERROR", "ERROR"))).toEqual(["Fastened 2"]);
  });
});

describe("parts", () => {
  type P = { id: string; name: string; part: string; eid?: string; v?: string; t?: number[] };
  const asm = (list: P[]): AssemblyDefinition => ({
    rootAssembly: {
      documentId: "d",
      elementId: "asm",
      documentMicroversion: "m",
      instances: list.map((p) => ({ id: p.id, name: `${p.name} <1>`, type: "Part", documentId: "d", elementId: p.eid ?? "ps", documentMicroversion: "m", partId: p.part, ...(p.v ? { documentVersion: p.v } : {}) })),
      occurrences: list.map((p) => ({ path: [p.id], transform: p.t ?? AT_ORIGIN })),
    },
    subAssemblies: [],
  });

  it("a part whose id changed with its Derive isn't new", () => {
    const a = asm([{ id: "1", name: "Plate", part: "A" }, { id: "2", name: "Spacer", part: "S" }, { id: "3", name: "Spacer", part: "S", t: at(10) }, { id: "4", name: "Motor", part: "M", eid: "x", v: "v1" }, { id: "5", name: "Old", part: "O" }]);
    const b = asm([{ id: "1", name: "Plate", part: "B" }, { id: "2", name: "Spacer", part: "S", t: at(3) }, { id: "3", name: "Spacer", part: "S", t: at(10) }, { id: "4", name: "Motor", part: "M", eid: "x", v: "v2" }, { id: "6", name: "New", part: "N" }]);
    const plate = { what: "shape" as const, name: "Plate", oldId: "A", newId: "B" };
    expect(changesOf(a, b, new Map([["ps", [plate]]])).map((c) => `${c.what} ${c.name} ${c.copies}`)).toEqual(["added New 1", "removed Old 1", "shape Plate 1", "version Motor 1", "moved Spacer 1"]);
  });

  it("a slide somewhere else isn't a system out of place, all of it is", () => {
    const own = asm([{ id: "a", name: "Plate", part: "A" }, { id: "b", name: "Slide", part: "B" }]);
    const inRobot = (x: number, y: number): AssemblyDefinition => ({ rootAssembly: { occurrences: [{ path: ["i"], transform: AT_ORIGIN }, { path: ["i", "a"], transform: at(x) }, { path: ["i", "b"], transform: at(y) }] } });
    expect(outOfPlace(inRobot(0, 50), "i", own)).toBe(false);
    expect(outOfPlace(inRobot(8, 58), "i", own)).toBe(true);
  });

  it("the way home undoes a turn and a move together", () => {
    const t = [0, -1, 0, 0.3, 1, 0, 0, -0.2, 0, 0, 1, 0.1, 0, 0, 0, 1]; // turned 90° and moved
    const h = homeward(t);
    const product = [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => [0, 1, 2, 3].reduce((n, k) => n + h[i * 4 + k] * t[k * 4 + j], 0)));
    product.forEach((x, i) => expect(x).toBeCloseTo(AT_ORIGIN[i], 9));
  });

  it("overlaps are between two systems, and not what's been marked fine", () => {
    const of = new Map([["a", ["300"]], ["b", ["400"]], ["c", ["300"]], ["screw", ["300", "400"]]]);
    const clash = (a: string, b: string, expected: string | null = null) => ({ a, b, expected });
    expect(overlapsBetween([clash("b", "a"), clash("a", "c"), clash("a", "screw"), clash("b", "c"), clash("a", "b", "screw in its hole")], of, new Set(["b|c"]))).toEqual([{ pair: ["300", "400"], n: 1 }]);
  });
});
