import { describe, expect, it } from "vitest";
import { otherOf, pairOf, twinSystems } from "./robotPair";

const url = (w: string, e = "b".repeat(24)) => `https://cad.onshape.com/documents/${"a".repeat(24)}/w/${w.repeat(24)}/e/${e}`;
const system = (id: string, name: string, over: { assemblyUrl?: string; total?: number } = {}) => ({ id, name, assemblyUrl: null as string | null, total: 5, ...over });
const robot = (id: string, kind: string, systems: ReturnType<typeof system>[] = [], over: { year?: number; folder?: string | null; locked?: boolean } = {}) => ({ id, name: id, year: 2027, kind, folder: null as string | null, systems, ...over });

describe("pairOf", () => {
  it("pairs a season's Robot B and Robot A from either side", () => {
    const robots = [robot("a", "robot_a"), robot("b", "robot_b"), robot("old-a", "robot_a", [], { year: 2026 }), robot("p", "project")];
    expect(pairOf(robots, "a")?.ids).toEqual(["b", "a"]);
    expect(pairOf(robots, "b")?.ids).toEqual(["b", "a"]);
    expect(pairOf(robots, "p")).toBeNull();
    expect(pairOf(robots, "old-a")).toBeNull();
  });

  it("counts Robot B's systems twice until Robot A has them", () => {
    const b = robot("b", "robot_b", [system("b1", "100 Drive", { assemblyUrl: url("1") }), system("b2", "200 Arm"), system("b3", "300 Intake"), system("b4", "Empty", { total: 0 })]);
    expect(pairOf([b], "b")).toEqual({ ids: ["b"], standIns: ["b1", "b2", "b3"] });
    // The drive by its Onshape branch, the arm by its name; Robot A's intake has no parts yet.
    const a = robot("a", "robot_a", [system("a1", "Drivetrain", { assemblyUrl: url("2") }), system("a2", " 200  arm"), system("a3", "300 Intake", { total: 0 })]);
    expect(pairOf([a, b], "a")).toEqual({ ids: ["b", "a"], standIns: ["b3"] });
  });

  it("leaves out a robot that's in Old or closed to the member", () => {
    const b = robot("b", "robot_b", [system("b1", "Drive")]);
    expect(pairOf([b, robot("a", "robot_a", [], { folder: "old" })], "b")?.ids).toEqual(["b"]);
    expect(pairOf([b, robot("a", "robot_a", [], { locked: true })], "b")).toBeNull();
    expect(pairOf([robot("b", "robot_b", [], { folder: "old" })], "b")).toBeNull();
  });
});

describe("otherOf", () => {
  it("takes the robot on branches of the same documents when a year has several", () => {
    const b = robot("b", "robot_b", [system("b1", "Drive", { assemblyUrl: url("1") })]);
    const first = robot("a-first", "robot_a", [system("x1", "Drive")]);
    const twin = robot("a-twin", "robot_a", [system("a1", "Drivetrain", { assemblyUrl: url("2") })]);
    expect(otherOf([first, twin, b], b)?.id).toBe("a-twin");
    expect(otherOf([first, b], b)?.id).toBe("a-first");
    expect(otherOf([b, robot("p", "project")], b)).toBeNull();
  });
});

describe("twinSystems", () => {
  it("matches by the Onshape branch first, then by name, one each", () => {
    const mine = [system("b1", "Drive", { assemblyUrl: url("1") }), system("b2", "Arm"), system("b3", "Only on B")];
    // The same document under another name wins over a system that only has the name.
    const theirs = [system("a0", "Drive"), system("a1", "Drivetrain", { assemblyUrl: url("2") }), system("a2", " arm ")];
    expect([...twinSystems(mine, theirs)]).toEqual([["b1", "a1"], ["b2", "a2"]]);
  });

  it("knows a system by its Basepart's branch too", () => {
    const at = (w: string) => ({ basepartUrl: url(w, "c".repeat(24)) });
    expect([...twinSystems([{ ...system("b1", "300"), ...at("1") }], [{ ...system("a1", "Shooter"), ...at("2") }])]).toEqual([["b1", "a1"]]);
  });
});
