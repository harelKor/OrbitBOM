import { describe, expect, it } from "vitest";
import { pickRobotOf, rowsFor, toLocal, toWorld, viewAt, type Live, type LiveRow } from "./live";

const row = (x: Partial<LiveRow>) => ({ id: "p", systemId: "s1", onshapeName: null, ...x }) as LiveRow;

describe("the strip in Onshape", () => {
  it("puts the row Onshape's name says first, then the open system's", () => {
    const live = { link: { robotId: "r", systemId: "s2", model: "final" }, rows: { k: [row({ id: "a", onshapeName: "M5x10" }), row({ id: "b", systemId: "s2", onshapeName: "M5x10" }), row({ id: "c", onshapeName: "M5x20" })] } } as unknown as Live;
    expect(rowsFor(live, "k", "M5x20 <3>").map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(rowsFor(live, "k", null)[0].id).toBe("b");
    expect(rowsFor(live, "other", null)).toEqual([]);
  });

  it("moves a point into a turned part's frame and back", () => {
    const t = [0, -1, 0, 0.1, 1, 0, 0, 0.2, 0, 0, 1, 0.3, 0, 0, 0, 1]; // a quarter turn, then a move
    expect(toWorld(t, [10, 0, 5])).toEqual([100, 210, 305]);
    expect(toLocal(t, [100, 210, 305]).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([10, 0, 5]);
  });

  it("finds the robot of an unlinked tab", () => {
    const g = (robotId: string, x = {}) => ({ robotId, old: false, year: 2026, here: false, sameWorkspace: false, ...x });
    expect(pickRobotOf([])).toBeNull();
    expect(pickRobotOf([g("a"), g("b", { here: true, old: true })])).toBe("b");
    expect(pickRobotOf([g("a", { year: 2027, old: true }), g("b", { sameWorkspace: true }), g("c", { year: 2027 })])).toBe("b");
    expect(pickRobotOf([g("a", { year: 2027, old: true }), g("c")])).toBe("c");
  });

  it("turns Onshape's camera into the CAD page's view", () => {
    // Read from Onshape on 2027-01-01, its usual corner view.
    const view = [0.866, -0.25, 0.433, 0, 0.5, 0.433, -0.75, 0, 0, 0.866, 0.5, 0, 0.052, -0.058, -0.623, 1];
    const projection = [2.0992, 0, 0, 0, 0, 3.5281, 0, 0, 0, 0, -2.325, 0, 0, 0, -1.1308, 1];
    const pose = viewAt({ view, projection, aspect: 1.68 }, [100, 200, 300])!.pose;
    expect(pose.target).toEqual([0.1, 0.3, -0.2]);
    expect(pose.dir).toEqual([0.433, 0.5, 0.75]); // from the front, the right and above
    expect(pose).toMatchObject({ projection: "ortho", aspect: 1.68 });
    expect(pose.half).toBeCloseTo(0.2834, 3);
    expect(viewAt(null, [0, 0, 0])).toBeNull();
    expect(viewAt({ view, projection: [1], aspect: 1 }, [0, 0, 0])).toBeNull();
  });
});
