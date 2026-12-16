import { describe, expect, it } from "vitest";
import { robotScope, scopedMessage, scopedTitle } from "./robotScope";

describe("robotScope", () => {
  it("names Robot A and Robot B, and nothing for projects and practice robots", () => {
    expect(robotScope("robot_b", "Intake")).toBe("Robot B · Intake");
    expect(robotScope("robot_a")).toBe("Robot A");
    expect(robotScope("robot_a", null, "Basepart")).toBe("Robot A · Basepart");
    expect(robotScope("project", "Intake")).toBeNull();
    expect(robotScope("practice", "Intake")).toBeNull();
    expect(robotScope(null, "Intake")).toBeNull();
  });

  it("puts the robot in titles and messages only when there is one", () => {
    expect(scopedTitle("Update BOM", "Robot B · Intake")).toBe("Update BOM · Robot B · Intake");
    expect(scopedTitle("Update BOM", null)).toBe("Update BOM");
    expect(scopedMessage("Committed as V3.", "Robot B · Intake")).toBe("Robot B · Intake: Committed as V3.");
    expect(scopedMessage("Robot B · Intake: Committed as V3.", "Robot B · Intake")).toBe("Robot B · Intake: Committed as V3.");
    expect(scopedMessage("Committed as V3.", null)).toBe("Committed as V3.");
  });
});
