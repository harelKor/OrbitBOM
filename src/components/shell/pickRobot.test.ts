import { describe, expect, it } from "vitest";
import { pickRobot } from "./pickRobot";

const a = { id: "a", folder: "old" };
const b = { id: "b", folder: null };
const c = { id: "c", folder: null };

describe("pickRobot", () => {
  it("takes the first id that exists, else the newest that isn't in Old", () => {
    expect(pickRobot([a, b, c], "gone", "c")?.id).toBe("c");
    expect(pickRobot([a, b, c], null)?.id).toBe("b");
    expect(pickRobot([a], undefined)).toBeNull();
  });

  it("sends the Build Team to its own project, not to one that's closed to them", () => {
    const mine = [{ ...b, locked: true }, { ...c, auto: true }, { id: "d", folder: null }];
    expect(pickRobot(mine, "b")?.id).toBe("c");
    expect(pickRobot(mine)?.id).toBe("c");
    // One an admin opened for them stays picked.
    expect(pickRobot(mine, "d")?.id).toBe("d");
  });
});
