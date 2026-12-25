import { describe, expect, it } from "vitest";
import { searchTutorials, topics } from "@/lib/tutorials/help";

const R = "11111111-2222-3333-4444-555555555555";
const first = (q: string) => searchTutorials(q)[0]?.item.slug;

describe("Making parts (To Fab) tutorials", () => {
  it("answers what the shop would type", () => {
    expect(first("how do i make a batch for the laser")).toBe("shop-fab-batches");
    expect(first("where do I download the dxf")).toBe("shop-fab-batches");
    expect(first("upload gcode to a batch")).toBe("shop-fab-batches");
    expect(first("how do I count parts I made")).toBe("count-parts-made");
    expect(first("move to qa")).toBe("count-parts-made");
    expect(first("post processing deburr")).toBe("count-parts-made");
    expect(first("auto layout")).toBe("auto-layout");
    expect(first("which plate should I cut from")).toBe("auto-layout");
    expect(first("nesting parts on a sheet")).toBe("auto-layout");
    expect(first("onshape layout")).toBe("auto-layout");
    expect(first("part needs laser then cnc")).toBe("multi-process-parts");
    expect(first("add a second process")).toBe("multi-process-parts");
    expect(first("print on the bambu")).toBe("print-parts");
    expect(first("3d printing")).toBe("print-parts");
    expect(first("send parts to zivudim")).toBe("factory-fab");
    expect(first("factory fab")).toBe("factory-fab");
    expect(first("what do i make now")).toBe("work-at-a-machine");
    expect(first("finish a job")).toBe("work-at-a-machine");
    expect(first("print a sticker")).toBe("print-stickers");
    expect(first("label printer")).toBe("print-stickers");
  });

  it("puts every To Fab page and window behind the ?", () => {
    expect(topics.forPage(`/robots/${R}/fab`)?.slug).toBe("shop-fab-batches");
    expect(topics.forPage(`/robots/${R}/fab`, "?machine=cnc")?.slug).toBe("shop-fab-batches");
    expect(topics.forPage(`/robots/${R}/fab`, "?machine=cnc&job=x")?.slug).toBeTruthy();
    expect(topics.forPage(`/robots/${R}/printing`)?.slug).toBe("print-parts");
    expect(topics.forPage(`/robots/${R}/printing/3d-bambu`)?.slug).toBe("print-parts");
    expect(topics.forPage(`/robots/${R}/factory`)?.slug).toBe("factory-fab");
    expect(topics.forPage(`/robots/${R}/factory/zivudim`)?.slug).toBe("factory-fab");
    expect(topics.topic(`/robots/${R}/fab`, "", "auto-layout")?.slug).toBe("auto-layout");
  });
});
