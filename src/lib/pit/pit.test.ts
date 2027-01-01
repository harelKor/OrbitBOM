import { TEAM_TOOLS, TOOL_SECTIONS } from "@/config/pitTools";
import { describe, expect, it } from "vitest";
import type { ReleasedSnapshot } from "@/db/schema";
import { MAX_PASTE, parsePaste } from "./paste";
import { matchOf, spareState, type SparePart } from "./spares";
import { atStage, bySection, ticked, typed, robotFor, finds, nextLeft, linesOfItem } from "./view";

const snap = (shapeSig: string | null, versionLabel = "V14", material: string | null = "Aluminum 4mm") => ({ name: "Plate", quantity: 1, material, shapeSig, versionLabel, status: "Released", at: "2027-01-01T00:00:00Z" }) as unknown as ReleasedSnapshot;
const part = (over: Partial<SparePart> = {}): SparePart => ({
  classification: "inhouse",
  quantity: 2,
  designState: "In Stock",
  process1: "laser",
  doneProcess1: 0,
  addedProcesses: [],
  qaHeld: false,
  cotsQa: false,
  inRobot: 0,
  releasedSnapshot: snap("a"),
  ...over,
});
const robotPart = (over: Partial<SparePart> = {}, spareQty = 2) => ({ ...part({ quantity: 4, ...over }), spareQty });

describe("the spare's version against the robot's", () => {
  it("compares the shapes both were made at", () => {
    expect(matchOf(snap("a"), snap("a", "V10"))).toBe("same");
    expect(matchOf(snap("a"), snap("b"))).toBe("different");
    expect(matchOf(snap("a"), snap(null))).toBe("unknown");
    expect(matchOf(null, snap("a"))).toBe("unknown");
    expect(matchOf(snap("a"), snap("a", "V14", "Polycarbonate 6mm"))).toBe("unknown");
  });

  it("counts finished spares that fit", () => {
    expect(spareState(robotPart(), [part()])).toMatchObject({ need: 2, ready: 2, coming: [], match: "same", remaking: false });
  });

  it("a different version isn't ready, and both versions are named", () => {
    expect(spareState(robotPart(), [part({ releasedSnapshot: snap("old", "V10") })])).toMatchObject({ ready: 0, match: "different", spare: "V10", robot: "V14" });
  });

  it("one wrong copy speaks for the line, the good ones still count", () => {
    const s = spareState(robotPart({}, 3), [part(), part({ quantity: 1, releasedSnapshot: snap("old", "V10") })]);
    expect(s).toMatchObject({ ready: 2, match: "different", spare: "V10" });
  });

  it("leaves out spares used on the robot, and lists the ones being made", () => {
    const s = spareState(robotPart(), [part({ quantity: 2, inRobot: 1 }), part({ quantity: 1, designState: "Released" })]);
    expect(s.ready).toBe(1);
    expect(s.coming).toHaveLength(1);
    expect(s.coming[0].count).toBe(1);
    expect(spareState(robotPart(), [part({ quantity: 1, inRobot: 1 })])).toMatchObject({ ready: 0, match: "none" });
  });

  it("says why it can't tell: the material, or no shape", () => {
    expect(spareState(robotPart(), [part({ releasedSnapshot: snap("a", "V14", "PLA") })])).toMatchObject({ match: "unknown", why: "material" });
    expect(spareState(robotPart(), [part({ releasedSnapshot: null })])).toMatchObject({ match: "unknown", why: null });
  });

  it("bought parts have no version, and a remade robot part says so", () => {
    const cots = { classification: "cots", process1: null, releasedSnapshot: null } as const;
    expect(spareState(robotPart(cots), [part(cots)])).toMatchObject({ match: "bought", remaking: false });
    expect(spareState(robotPart({ designState: "Released" }), [part()]).remaking).toBe(true);
  });
});

describe("paste from a sheet", () => {
  it("reads the name and the quantity, one line a row", () => {
    expect(parsePaste("Allen keys\t2\r\nRivets\ta pack\r\n\r\nTape")).toEqual([
      { name: "Allen keys", amount: "2" },
      { name: "Rivets", amount: "a pack" },
      { name: "Tape", amount: null },
    ]);
  });
  it("skips empty first cells and the sheet's tick boxes", () => {
    expect(parsePaste("\tDrill\t1\tTRUE\nTRUE\tVice\tFALSE\n\t\t")).toEqual([
      { name: "Drill", amount: "1" },
      { name: "Vice", amount: null },
    ]);
  });
  it("stops at the limit", () => {
    expect(parsePaste(Array(MAX_PASTE + 20).fill("x").join("\n"))).toHaveLength(MAX_PASTE);
  });
});

describe("the list's layout", () => {
  const l = (section: string | null, ticks = {}) => ({ section, ticks });
  it("puts headings in the order they appear, lines without one last", () => {
    expect(bySection([l(null), l("B"), l("A"), l("B")]).map((s) => [s.name, s.lines.length])).toEqual([["B", 2], ["A", 1], [null, 1]]);
  });
  it("asks back only for what was packed", () => {
    const lines = [l("A", { packed: {} }), l("A"), l("A", { back: {} })];
    expect(atStage(lines, "back")).toEqual([lines[0], lines[2]]);
    expect(atStage(lines, "packed")).toEqual(lines);
  });
  it("counts a stage's ticks and lists what was typed once", () => {
    expect(ticked([l("A", { packed: {} }), l("A", { back: {} })], "packed")).toBe(1);
    expect(typed(["Drawer 1", null, "Drawer 1", "Cart"])).toEqual(["Drawer 1", "Cart"]);
  });
});

describe("the robot a new event starts with", () => {
  const robot = (id: string, spares: boolean, needs: number) => ({ id, name: id, spares, needs });
  it("is one whose parts need spares, the one being worked on first", () => {
    const list = [robot("newest", true, 0), robot("a", true, 3), robot("b", true, 1)];
    expect(robotFor(list, null)).toBe("a");
    expect(robotFor(list, "b")).toBe("b");
    expect(robotFor(list, "newest")).toBe("a");
  });
  it("else the Robot A being worked on, else the first one", () => {
    const list = [robot("practice", false, 0), robot("a", true, 0), robot("old a", true, 0)];
    expect(robotFor(list, "old a")).toBe("old a");
    expect(robotFor(list, "practice")).toBe("a");
    expect(robotFor([], null)).toBeNull();
  });
});

describe("the sectioned tool list", () => {
  const at = (section: string | null, packed: boolean) => ({ section, ticks: packed ? { packed: true } : {} });
  it("opens the next section with something left, going round", () => {
    const lines = [at("A", true), at("B", false), at("C", true), at(null, false)];
    expect(nextLeft(lines, "packed")).toBe("B");
    expect(nextLeft(lines, "packed", "B")).toBe("");
    expect(nextLeft(lines, "packed", "")).toBe("B");
    expect(nextLeft([at("A", true)], "packed")).toBeNull();
    expect(nextLeft([at("A", true)], "checked")).toBe("A");
  });
  it("finds a tool by any words of its name or box", () => {
    const line = { name: "מקדח 4.2", box: "Drawer 3" };
    expect(finds(line, "4.2 מקדח")).toBe(true);
    expect(finds(line, "drawer 3")).toBe(true);
    expect(finds(line, "אלן")).toBe(false);
  });
  it("holds every tool once, under ten sections", () => {
    expect(TOOL_SECTIONS).toHaveLength(10);
    expect(TEAM_TOOLS).toHaveLength(100);
    expect(new Set(TEAM_TOOLS.map((t) => t.name)).size).toBe(100);
    expect(TEAM_TOOLS.every((t) => t.name && t.amount)).toBe(true);
  });
});

describe("linesOfItem", () => {
  const line = (name: string, itemId: string | null = null, partId: string | null = null) => ({ name, itemId, partId });
  it("takes the lines linked to the item, and hand-typed ones of its name", () => {
    const lines = [line("Drill", "i1"), line(" drill "), line("Drill", "i2"), line("Drill", null, "p1"), line("Saw")];
    expect(linesOfItem(lines, { id: "i1", name: "Drill" })).toEqual([lines[0], lines[1]]);
  });
});
