import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

// Plain questions members would type, each answered first by the right BOM tutorial.
const first = (q: string) => searchTutorials(q)[0]?.item.slug;
const R = "11111111-2222-3333-4444-555555555555";
const S = "66666666-7777-8888-9999-000000000000";

describe("BOM tutorials in the help search", () => {
  it.each([
    ["how much of the robot is done", "robot-dashboard"],
    ["what does the 3d status view show", "robot-dashboard"],
    ["how do i create a new robot", "new-robot"],
    ["add a system to the robot", "new-robot"],
    ["how do i find a part in the bom", "system-bom"],
    ["show only cots parts", "system-bom"],
    ["switch to kanban view", "system-bom"],
    ["where do i write a note on a part", "part-window"],
    ["locate part in robot", "part-window"],
    ["how do i change a part status", "part-status"],
    // Counting pieces is To Fab's tutorial; part-status links to it.
    ["count parts with plus and minus", "count-parts-made"],
    ["move to qa", "count-parts-made"],
    ["how do i set the material of a part", "materials"],
    ["edit many parts at once", "bulk-edit"],
    ["box select parts", "bulk-edit"],
    ["add a part that isnt in onshape", "manual-parts"],
    ["merge duplicate parts", "manual-parts"],
    ["approve suggested changes", "ai-review"],
    ["ai review", "ai-review"],
    ["revert the system to an old version", "bom-versions"],
    ["what does outdated mean", "bom-versions"],
  ])("%s → %s", (q, slug) => {
    expect(first(q)).toBe(slug);
  });
});

describe("BOM pages and windows behind the ?", () => {
  it("picks the page's tutorial", () => {
    expect(topics.forPage(`/robots/${R}`)?.slug).toBe("robot-dashboard");
    expect(topics.forPage(`/robots/${R}/main`)?.slug).toBe("robot-dashboard");
    expect(topics.forPage("/robots/new")?.slug).toBe("new-robot");
    expect(topics.forPage(`/robots/${R}/systems/${S}`)?.slug).toBe("system-bom");
    expect(topics.forPage(`/robots/${R}/review`)?.slug).toBe("ai-review");
    // /reviews only redirects to the CAD page.
    expect(topics.forPage("/reviews")?.slug).toBe("cad-page");
  });
  it("lets the open window win", () => {
    expect(topics.topic(`/robots/${R}/systems/${S}`, "", "part")?.slug).toBe("part-window");
    expect(topics.topic(`/robots/${R}/systems/${S}`, "", "bulk-edit")?.slug).toBe("bulk-edit");
    expect(topics.topic(`/robots/${R}/systems/${S}`, "", "versions")?.slug).toBe("bom-versions");
  });
});
