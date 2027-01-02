import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

// Plain questions members would type, each answered first by the right Assembly tutorial.
const first = (q: string) => searchTutorials(q)[0]?.item.slug;
const R = "11111111-2222-3333-4444-555555555555";

describe("Assembly tutorials in the help search", () => {
  it.each([
    ["how do i build the intake", "assembly-guide"],
    ["assembly instructions", "assembly-guide"],
    ["what is a sub-assembly", "assembly-guide"],
    ["why is this part in the wrong sub assembly", "assembly-guide"],
    ["how do i mark a step as done", "assembly-tick"],
    ["untick a step", "assembly-tick"],
    ["how do i write assembly steps", "assembly-write"],
    ["add a step to the assembly guide", "assembly-write"],
    ["reorder steps", "assembly-write"],
    ["how long do i cut the cable", "robot-wiring"],
    ["which pdp channel", "robot-wiring"],
    ["a part broke in a match", "robot-issues"],
    ["lessons learned", "robot-issues"],
    ["packing list for the competition", "pit-packing"],
    ["what spares do we bring", "pit-packing"],
  ])("%s → %s", (q, slug) => {
    expect(first(q)).toBe(slug);
  });

  it("opens the guide from the Assembly page's ?", () => {
    expect(topics.forPage(`/robots/${R}/assembly`)?.slug).toBe("assembly-guide");
    expect(topics.forPage(`/robots/${R}/assembly`, "?at=x")?.slug).toBe("assembly-guide");
  });

  it("opens their own help from the Wiring, Issues and Pit pages' ?", () => {
    expect(topics.forPage(`/robots/${R}/wiring`)?.slug).toBe("robot-wiring");
    expect(topics.forPage(`/robots/${R}/issues`)?.slug).toBe("robot-issues");
    expect(topics.forPage("/pit")?.slug).toBe("pit-packing");
    expect(topics.forPage(`/pit/${R}`)?.slug).toBe("pit-packing");
  });
});
