import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

const R = "11111111-2222-3333-4444-555555555555";
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("CAD page tutorials", () => {
  it("answer plain questions", () => {
    expect(first("how do i rotate the robot in 3d")).toBe("cad-3d-view");
    expect(first("3d view is laggy on my phone")).toBe("cad-3d-view");
    expect(first("how to see only one system")).toBe("cad-page");
    expect(first("hide a part")).toBe("cad-hide-section-measure");
    expect(first("measure the distance between two holes")).toBe("cad-hide-section-measure");
    expect(first("section view")).toBe("cad-hide-section-measure");
    expect(first("explode the robot")).toBe("cad-move-parts");
    expect(first("how do i comment on a part")).toBe("cad-comments");
    expect(first("mentor approve comment")).toBe("cad-comment-states");
    expect(first("start a design review")).toBe("design-reviews");
    expect(first("compare two versions")).toBe("cad-versions");
    expect(first("how heavy is the robot")).toBe("design-check");
    expect(first("find overlapping parts")).toBe("design-check");
    expect(first("add a dimension to the drawing")).toBe("part-drawings");
  });

  it("cover every CAD page URL", () => {
    expect(topics.forPage(`/robots/${R}/cad-review`)?.slug).toBe("cad-page");
    expect(topics.forPage(`/robots/${R}/cad-review`, `?system=${R}`)?.slug).toBe("cad-page");
    expect(topics.forPage(`/robots/${R}/cad-review/robot`)?.slug).toBe("cad-page");
    expect(topics.forPage(`/robots/${R}/systems/${R}/cad-review`)?.slug).toBe("cad-page");
  });

  it("explain the windows while they're open", () => {
    expect(topics.topic(`/robots/${R}/cad-review`, "", "comment")?.slug).toBe("cad-comments");
    expect(topics.topic(`/robots/${R}/cad-review`, "", "design-check")?.slug).toBe("design-check");
    expect(topics.topic(`/robots/${R}/systems/${R}`, "", "drawing")?.slug).toBe("part-drawings");
  });
});
