import { describe, expect, it } from "vitest";
import { partStory, type StoryHistory } from "./story";

const at = (min: number) => new Date(Date.UTC(2026, 11, 31, 10, min));
const h = (batchId: string, min: number, field: string, oldValue: unknown, newValue: unknown, over: Partial<StoryHistory> = {}): StoryHistory => ({ batchId, at: at(min), field, oldValue, newValue, by: "Noa", via: "ui", ...over });

describe("a part's life story", () => {
  it("makes one event of each save, newest first", () => {
    const story = partStory({
      history: [
        h("a", 0, "created", null, true, { via: "sync", by: null }),
        h("b", 5, "designState", "Not Started", "Released"),
        h("c", 10, "doneProcess1", 0, 3),
        h("c", 10, "designState", "Released", "In Process 1"),
        h("d", 15, "doneProcess1", 3, 4),
        h("e", 20, "material", "A", "B"),
        h("e", 20, "quantity", 4, 5),
        h("f", 25, "overriddenFields", [], ["material"]),
        h("g", 30, "inRobot", 0, 2, { via: "mcp" }),
        h("i", 31, "designState", "In Stock", "Ready for QA"),
      ],
      qa: [],
      batches: [],
      comments: [],
    });
    expect(story.map((e) => [e.kind, e.text, e.by])).toEqual([
      ["status", "Status: Ready QA", "Noa"],
      ["robot", "In Robot: 2", "Noa's Claude"],
      ["edit", "Changed: Material, Quantity", "Noa"],
      ["made", "Made: 4", "Noa"],
      ["status", "Status: In Process 1", "Noa"],
      ["status", "Status: Released", "Noa"],
      ["added", "Added from Onshape", "Onshape"],
    ]);
  });

  it("tells QAs, batches and comments in among them", () => {
    const story = partStory({
      history: [],
      qa: [
        { id: "q1", at: at(1), outcome: "Reproduction", by: "Dan", note: "Burrs", failed: ["Deburred"], failedCount: 2, checkedCount: 6, photo: "https://r2/x.jpg" },
        { id: "q2", at: at(9), outcome: "approved", by: "Dan", note: null, failed: [], failedCount: null, checkedCount: null },
      ],
      batches: [{ id: "b1", name: "Laser 3", machine: "laser", madeBy: "Noa", startedAt: at(3), finishedAt: null }],
      comments: [{ id: "c1", at: at(5), by: "Yael", body: "Hole too close", state: "done" }],
    });
    expect(story.map((e) => e.text)).toEqual(["QA passed", "Comment (done)", "Started in a batch", "QA failed: 2 of 6, Reproduction"]);
    expect(story.at(-1)).toMatchObject({ bad: true, detail: "Deburred. Burrs", photo: "https://r2/x.jpg" });
    expect(story[1].detail).toBe("Hole too close");
  });
});
