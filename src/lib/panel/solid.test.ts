import { describe, expect, it } from "vitest";
import type { AssemblyDefinition } from "@/lib/model/assembly";
import { aroundNow, contextOf, featuresOf, gripOf, isNothing, newer, planOf, tabName, wantedOf } from "./solid";
import { AT_ORIGIN, rowsOf, type RobotSystem } from "./wholeRobot";

const V = (label: string, day: number) => ({ label, at: `2027-01-0${day}T10:00:00Z`, mv: `m-${label}` });
const system = (name: string, more: Partial<RobotSystem> = {}): RobotSystem => ({ id: name, name, final: { did: `d${name}`, eid: "asm" }, studio: false, basepart: null, branch: null, newest: { versionId: "v3", label: "V3", at: V("V3", 3).at }, known: { v1: V("V1", 1), v3: V("V3", 3), v9: V("V9", 9) }, ...more });
const around = (list: { s: string; v: string }[]): AssemblyDefinition => ({
  rootAssembly: {
    instances: [{ id: "own", type: "Part", documentId: "doc", elementId: "studio", partId: "P" }, ...list.map(({ s, v }) => ({ id: `i${s}`, type: "Assembly", documentId: `d${s}`, elementId: "asm", documentVersion: v }))],
    occurrences: [{ path: ["own"], transform: AT_ORIGIN }, ...list.flatMap(({ s }) => [{ path: [`i${s}`], transform: AT_ORIGIN }, { path: [`i${s}`, "hid"], transform: AT_ORIGIN, hidden: true }, { path: [`i${s}`, "p"], transform: AT_ORIGIN }])],
  },
  subAssemblies: [{ documentId: "d300", elementId: "asm", instances: [{ id: "hid", type: "Part", partId: "A" }, { id: "p", type: "Part", partId: "B" }] }],
});
const systems = [system("300"), system("400"), system("500", { studio: true }), system("600", { newest: null })];

describe("solid systems", () => {
  it("takes in the ticked ones at their last Update CAD, and only what has one", () => {
    const rows = rowsOf(systems, around([]));
    const want = wantedOf(rows, new Set(["300", "500", "600"]));
    expect(want).toEqual({ 300: "v3" });
    expect(planOf(rows, want)).toEqual({ remove: [], move: [], insert: [{ documentId: "d300", versionId: "v3", elementId: "asm", isAssembly: true, isWholePartStudio: false }] });
  });

  it("moves an older one, leaves a newer one and takes out the unticked", () => {
    const rows = rowsOf(systems, around([{ s: "300", v: "v1" }, { s: "400", v: "v9" }]));
    expect(aroundNow(rows)).toEqual({ 300: "v1", 400: "v9" });
    expect(newer(rows).map((r) => r.system.name)).toEqual(["300"]);
    const both = planOf(rows, wantedOf(rows, new Set(["300", "400"])));
    expect(both).toEqual({ remove: [], insert: [], move: [{ fromReference: { documentId: "d300", elementId: "asm", versionId: "v1" }, toReference: { documentId: "d300", elementId: "asm", versionId: "v3" } }] });
    expect(planOf(rows, wantedOf(rows, new Set(["400"])))).toEqual({ remove: ["i300"], insert: [], move: [] });
    expect(isNothing(planOf(rows, aroundNow(rows)))).toBe(true);
  });

  it("holds on to a part that's shown", () => {
    expect(gripOf(around([{ s: "300", v: "v3" }]), { did: "doc", eid: "studio" })).toEqual({ own: "own", hold: { path: ["i300", "p"], partId: "B" } });
    expect(gripOf(around([]), { did: "doc", eid: "studio" }).hold).toBeNull();
  });

  it("tells its own connector from features that use the systems", () => {
    const taken = { featureId: "x", featureType: "importForeign", name: "In context entity", parameters: [{ parameterId: "isInContext", value: true }] };
    const f = (featureId: string, name: string, more = {}) => ({ featureId, name, featureType: "mateConnector", subFeatures: [taken], ...more });
    expect(featuresOf({ features: [f("a", "Systems around 1", { suppressed: true }), f("b", "Hole 2"), { featureId: "c", featureType: "extrude", name: "Plate" }] })).toEqual({ holders: ["a"], users: ["Hole 2"] });
  });

  it("finds its own context beside a member's", () => {
    const c = (id: string, tab: string, on: boolean) => ({ id, eid: id, tab, on });
    expect(contextOf([c("1", "Intake", true), c("2", tabName("Plates"), false)])?.id).toBe("2");
    expect(contextOf([c("1", "Intake", true)])).toBeNull();
  });
});
