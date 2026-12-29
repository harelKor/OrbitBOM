import { describe, expect, it } from "vitest";
import { pairOf, twinSystems } from "./robotPair";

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

it("finds each system's twin once: by its Onshape link, then by its name", () => {
  const b = [system("b1", "100 Drive", { assemblyUrl: url("1") }), system("b2", "200 Arm"), system("b3", "300 Intake")];
  const a = [system("a2", " 200  arm"), system("a1", "300 Intake", { assemblyUrl: url("2") }), system("a4", "400 Climber")];
  // The link wins over the name: Robot A's "300 Intake" is the drive's document.
  expect([...twinSystems(b, a)]).toEqual([["b1", "a1"], ["b2", "a2"]]);
});
