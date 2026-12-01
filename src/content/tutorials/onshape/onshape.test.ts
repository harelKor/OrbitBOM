import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

const R = "11111111-2222-3333-4444-555555555555";
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("Onshape tutorials", () => {
  it("answer plain questions", () => {
    expect(first("how do i link an assembly to a system")).toBe("sync-system");
    expect(first("update cad")).toBe("update-cad");
    expect(first("what is a sub version v12 v1")).toBe("update-cad");
    expect(first("3d is old after onshape change")).toBe("update-cad");
    expect(first("sync a part studio as basepart")).toBe("basepart-final");
    expect(first("difference between basepart and final")).toBe("basepart-final");
    expect(first("show sketches in 3d")).toBe("geometry-sketches");
    expect(first("insert parts from last year robot")).toBe("insert-parts");
    expect(first("insert a bearing from the shelf into onshape")).toBe("insert-parts");
    expect(first("comment from onshape with a screenshot")).toBe("panel-comments");
    expect(first("how many onshape calls are left")).toBe("onshape-calls");
    expect(first("team reached today's onshape call limit")).toBe("onshape-calls");
  });

  it("cover every Onshape panel page", () => {
    expect(topics.forPage("/onshape/panel", "?documentId=x")?.slug).toBe("sync-system");
    expect(topics.forPage("/onshape/panel", "?documentId=x&kind=partstudio")?.slug).toBe("basepart-final");
    expect(topics.forPage("/onshape/panel/comments", "?systemId=x")?.slug).toBe("panel-comments");
    expect(topics.forPage("/onshape/panel/geometry")?.slug).toBe("geometry-sketches");
    expect(topics.forPage("/onshape/panel/insert", "?tab=shelf")?.slug).toBe("insert-parts");
    expect(topics.forPage("/onshape/connect", "?code=x")?.slug).toBe("sync-system");
  });

  it("explain the Commit windows while they're open", () => {
    expect(topics.topic(`/robots/${R}/systems/${R}`, "", "commit")?.slug).toBe("sync-system");
    expect(topics.topic("/onshape/panel", "", "cad-commit")?.slug).toBe("update-cad");
  });
});
