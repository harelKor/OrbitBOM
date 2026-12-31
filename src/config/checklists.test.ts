import { describe, expect, it } from "vitest";
import { RELEASE_GROUPS, RELEASE_LINE_IDS, releaseGroups } from "./checklists";

const ids = (kind: string | null) => releaseGroups(kind).flatMap((g) => g.lines.map((l) => l.id));

describe("release lines by kind of project", () => {
  it("asks a prototype for two lines only", () => {
    expect(releaseGroups("prototypes").flatMap((g) => g.lines.map((l) => l.text))).toEqual(["Right material and thickness", "Screws and bought parts are here"]);
  });
  it("keeps the full list for the robots, and all but the whole-robot lines for a project", () => {
    const all = RELEASE_GROUPS.flatMap((g) => g.lines.map((l) => l.id));
    for (const kind of ["robot_a", "robot_b", "practice", null]) expect(ids(kind)).toEqual(all);
    const robot = RELEASE_GROUPS.find((g) => g.id === "robot")!.lines.map((l) => l.id);
    expect(ids("project")).toEqual(all.filter((id) => !robot.includes(id)));
  });
  it("every line can be ticked, under an id of its own", () => {
    for (const kind of ["robot_a", "project", "prototypes"]) for (const id of ids(kind)) expect(RELEASE_LINE_IDS).toContain(id);
    expect(new Set(RELEASE_LINE_IDS).size).toBe(RELEASE_LINE_IDS.length);
  });
});
