import { describe, expect, it } from "vitest";
import { robotHref, sectionOf, tagComments, type CommentRobot } from "./robots";

const comment = (id: string, systemId: string | null, systemName: string | null = null): { id: string; systemId: string | null; systemName: string | null; robot?: CommentRobot } => ({ id, systemId, systemName });

describe("tagComments", () => {
  it("puts the robot on each comment, and the other robot's beside the same system here", () => {
    const mine = tagComments([comment("1", "a1", "Drive")], "Robot A");
    expect(mine[0].robot).toEqual({ label: "Robot A", away: false, system: null });
    const systems = [{ id: "a1", name: "Drivetrain" }, { id: "a2", name: "Arm" }];
    const theirs = tagComments([comment("2", "b1", "Drive"), comment("3", null), comment("4", "b9", "Climber")], "Robot B", { systems, twins: { a1: "b1" } });
    expect(theirs.map((c) => c.robot)).toEqual([
      { label: "Robot B", away: true, system: { id: "a1", name: "Drivetrain" } },
      { label: "Robot B", away: true, system: null },
      { label: "Robot B", away: true, system: null },
    ]);
    // Where the list puts them: under this robot's system; a system it doesn't have is a section of its own
    // that can't be isolated here.
    expect([...mine, ...theirs].map(sectionOf)).toEqual([
      { id: "a1", name: "Drive", here: true },
      { id: "a1", name: "Drivetrain", here: true },
      { id: null, name: null, here: false },
      { id: "b9", name: "Climber", here: false },
    ]);
  });
});

describe("robotHref", () => {
  it("keeps the place and the view, not a version being looked at", () => {
    expect(robotHref("a", { model: "final" })).toBe("/robots/a/cad-review");
    expect(robotHref("a", { systemId: "s", model: "basepart", hash: "#v=abc&ver=final.visit.robot.rv:1" })).toBe("/robots/a/cad-review?system=s&model=basepart#v=abc");
  });
});
