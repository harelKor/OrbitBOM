import { describe, expect, it, vi } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import { drawingChecks, qaMarks } from "./checks";
import { extraViews } from "./extra";
import { pocketPlate } from "./fixtures/pocketPlate";
import { gear, sliced, standoff, steppedRound, steppedShaft } from "./fixtures/turned";
import { applyEdits, clashes, dimLabel, layoutFor, noteLabel, turnViews } from "./layout";
import { firstViews, lookAxes, pockets, workedFromBack } from "./looks";
import { type Part, readBlock, readPart } from "./read";
import { outlineView } from "./section";
import { drawingSummary } from "./summary";
import { EditError, type Ops, toolEdits } from "./toolEdits";

vi.mock("server-only", () => ({}));

const title = { name: "Part" };
const { body, mesh } = pocketPlate();
const plate = readPart(body)!;
const run = (part: Part, ops: Ops, edits: DrawingEdits = {}, shape = { mesh, body, rev: "r1" }) => {
  let n = 0;
  const made = toolEdits({ part, edits, title, extras: extraViews(shape.body, edits.extra), machines: ["cnc"], shape, newId: () => `ai:${++n}` }, ops);
  return { ...made, sheet: applyEdits(layoutFor(part, title, made.edits, made.extras), made.edits) };
};
const words = (d: { notes: Parameters<typeof noteLabel>[0][] }) => d.notes.map((n) => noteLabel(n));

describe("the first draft", () => {
  const draw = (part: Part) => layoutFor(part, title, {});
  it("notes a standoff's tap and gives its length ±0.1, not a tube's bore and wall", () => {
    for (const bore of [4, 4.2, 4.32]) {
      const d = draw(readPart(standoff(40, bore).body)!);
      expect(words(d)).toEqual(["M5 tapped, both ends"]);
      expect(d.dims.map(dimLabel)).toEqual(["40 ±0.10", "Ø8"]);
    }
    // A short one is tapped right through.
    expect(words(draw(readPart(standoff(12).body)!))).toEqual(["M5 tapped"]);
    // A tube stays a tube, with no tolerance.
    const tube = draw(readPart(sliced([{ len: 100, d: 25 }], 22).body)!);
    expect(words(tube)).toEqual(["Wall 1.5"]);
    expect(tube.dims[0].tol).toBeUndefined();
  });

  it("gives every turned step its diameter and length", () => {
    const p = readPart(steppedShaft().body)!;
    expect(p.kind).toBe("hex-shaft");
    const by = Object.fromEntries(draw(p).dims.map((d) => [d.id, dimLabel(d)]));
    expect(by).toEqual({ "dim:length": "88 ±0.10", "dim:flats": "12.7", "dim:step-d:0": "Ø8", "dim:step-d:1": "Ø12", "dim:step-d:2": "Ø8", "dim:step-l:0": "12", "dim:step-l:1": "6", "dim:step-l:2": "10" });
    const seen = (e: DrawingEdits) => drawingChecks(p, e, ["lathe"]).filter((c) => c.seen).map((c) => c.id);
    expect(seen({})).toEqual(["step-diameters", "step-lengths", "bores"]);
    expect(seen({ hidden: ["dim:step-d:1"] })).toEqual(["step-lengths", "bores"]);
    // The end view still shows the hex behind the turned end.
    if (p.kind !== "hex-shaft") throw new Error(p.kind);
    expect(Math.max(...p.end.lines.flat().map((q) => q[1]))).toBeCloseTo(12.7, 1);

    const r = readPart(steppedRound().body)!;
    expect(draw(r).dims.map(dimLabel)).toEqual(["43 ±0.10", "Ø20", "Ø12", "Ø10", "10", "8"]);
  });

  it("lets a member take the length's tolerance off", () => {
    const p = readPart(standoff().body)!;
    expect(applyEdits(draw(p), { tol: { "dim:length": [0, 0] } }).dims[0].tol).toBeUndefined();
  });

  it("knows the 20x27 bearing and tubes through a plate", () => {
    if (plate.kind !== "plate") throw new Error(plate.kind);
    const sized = (d: number): Part => ({ ...plate, front: { ...plate.front, holes: [{ faceId: "h", at: [50, 30], d }] } });
    const text = (d: number) => words(draw(sized(d))).filter((t) => t.includes("fit for"));
    expect(text(27.1)).toEqual(["light press fit for\n20x27x4 Radial Bearing\nØ27.1"]);
    expect(text(25.1)).toEqual(["precise slip fit for\n25mm tube\nØ25.1"]);
    expect(text(20.2)).toEqual(["slip fit for\n20mm tube\nØ20.2"]);
    expect(text(18.1)).toEqual([]); // a flange's room: only when something sits there
  });

  it("comes with an isometric, and a back view when the back is worked, clear of everything", () => {
    expect(workedFromBack(plate, body)).toBe(true);
    const extra = firstViews(plate, body, mesh, "r1");
    expect(extra.map((x) => x.key)).toEqual(["addback", "addiso"]);
    const d = layoutFor(plate, title, { extra }, extraViews(null, extra));
    expect(clashes(turnViews(d))).toEqual([]);
    expect(d.snaps.some((s) => s.view === "addiso")).toBe(false); // nothing there is a true size
    expect(d.snaps.some((s) => s.view === "addback")).toBe(true);
    // Seen from the back the pocket is hidden and the seat, right in front, is mirrored to the left.
    const back = extra[0].out!;
    expect(back.holes).toHaveLength(6);
    expect(back.holes.find((h) => h.faceId === "seat")!.at[0]).toBeCloseTo(plate.kind === "plate" ? plate.front.w - plate.front.holes.find((h) => h.faceId === "seat")!.at[0] : 0, 1);
  });

  it("draws a part that's no plate, tube or shaft from its 3D shape", () => {
    const g = gear();
    expect(readPart(g.body)).toBeNull();
    const p = readBlock(g.body, (w, h) => outlineView(g.mesh, g.body, w, h, false, 0.02))!;
    expect(p.kind).toBe("block");
    const d = draw(p);
    expect(d.dims.map((x) => x.id)).toEqual(["dim:width", "dim:height", "dim:depth"]);
    expect(words(d)).toEqual(["light press fit for\n8x16x5 Radial Bearing\nØ16.1"]);
    expect(drawingChecks(p, {}, ["cots", "lathe"]).map((c) => c.id)).toContain("step-diameters");
    expect(drawingChecks(p, {}, ["cnc"]).map((c) => c.id)).toEqual(["size", "holes", "tolerances", "fits"]);
  });
});

describe("edit_drawing", () => {
  it("one note for several holes, an arrow to each and the count", () => {
    const { sheet, edits } = run(plate, { addNotes: [{ text: "from the pocket side", holes: ["floor-m5-0", "floor-m5-1"] }] });
    const n = sheet.notes.find((x) => x.id === "ai:1")!;
    expect(n.text).toBe("2× from the pocket side");
    expect([n.leader, ...n.more!]).toEqual(["floor-m5-0", "floor-m5-1"].map((id) => sheet.holes.find((h) => h.id === id)!.at));
    expect(edits.hidden).toEqual([]); // it adds to the tap note, doesn't replace it
    expect(clashes(turnViews(sheet))).toEqual([]);
  });

  it("a fit links what it fits, replaces the app's own note and goes to QA", () => {
    const { sheet, edits, did } = run(plate, { addNotes: [{ holes: ["bearing"], fit: { strength: "slip", to: { name: "Bushing", partId: "00000000-0000-4000-8000-000000000001" } }, text: "glue it" }] });
    expect(words(sheet).filter((t) => t.includes("22.35"))).toEqual(["slip fit for\nBushing\nØ22.35\nglue it"]);
    expect(qaMarks(sheet, edits)).toContain("ai:1");
    expect(did.some((x) => x.includes("replaced by the new note"))).toBe(true);
    // One with only a name is marked for QA by hand.
    const named = run(plate, { addNotes: [{ diameter: 16.1, fit: { to: { name: "Dowel" } } }] });
    expect(named.edits.qa).toEqual(["ai:1"]);
    // Room for something isn't a fit: QA doesn't measure it.
    const room = run(plate, { addNotes: [{ diameter: 16.1, clearance: { name: "Insert" } }] });
    expect(words(room.sheet)).toContain("clearance for\nInsert\nØ16.1, from the back");
    expect(qaMarks(room.sheet, room.edits)).not.toContain("ai:1");
  });

  it("dimensions between corners read the part's own size, with a tolerance and words", () => {
    const { sheet } = run(plate, { addDims: [{ view: "front", from: { x: 20, y: 50.3 }, to: { x: 80, y: 50 }, dir: "h", tolerance: [0.1, 0], words: "pocket" }] });
    expect(dimLabel(sheet.dims.at(-1)!)).toBe("60 +0.10/0 pocket");
    expect(clashes(turnViews(sheet))).toEqual([]);
    expect(() => run(plate, { addDims: [{ view: "front", from: { x: 40, y: 40 }, to: { x: 80, y: 50 }, dir: "h" }] })).toThrow(/Nearest corners/);
    expect(() => run(plate, { addDims: [{ view: "front", from: { x: 20, y: 50 }, to: { x: 80, y: 50 }, dir: "v" }] })).toThrow(EditError);
  });

  it("a hole's diameter as a dimension carries its tolerance", () => {
    const { sheet, edits } = run(plate, { addNotes: [{ holes: ["m5-0", "m5-1"], size: true, tolerance: [0.05, 0], words: "ream" }] });
    expect(words(sheet)).toContain("2× Ø4.2 +0.05/0\nream");
    expect(qaMarks(sheet, edits)).toContain("ai:1");
  });

  it("adds a section through a hole and the depth measured on it", () => {
    const one = run(plate, { addViews: [{ look: "section", line: "vertical", hole: "seat" }] });
    const key = one.edits.extra![0].key;
    expect(one.sheet.notes.some((n) => n.text === "Section A-A")).toBe(true);
    // The seat is cut 6 deep from the back.
    const view = one.extras[0].view;
    expect([view.w, view.h].map(Math.round).sort((a, b) => a - b)).toEqual([10, 60]);
    const xs = [...new Set(one.sheet.snaps.filter((s) => s.view === key).map((s) => Math.round((s.at[0] - one.sheet.views.find((v) => v.key === key)!.x) / one.sheet.views.find((v) => v.key === key)!.s)))].sort((a, b) => a - b);
    expect(xs).toEqual(expect.arrayContaining([0, 10]));
    expect(xs.some((x) => x === 4 || x === 6)).toBe(true);
    // Taking the view away takes what's on it too.
    const gone = run(plate, { removeViews: [key] }, one.edits);
    expect(gone.edits.extra).toEqual([]);
    expect(() => run(plate, { removeViews: ["front"] })).toThrow(/added view/);
  });

  it("won't dimension an isometric, and says so when there's no 3D shape", () => {
    const iso = run(plate, { addViews: [{ look: "isometric" }] });
    expect(() => run(plate, { addDims: [{ view: "addiso", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, dir: "h" }] }, iso.edits)).toThrow(/true size/);
    expect(() => toolEdits({ part: plate, edits: {}, title, extras: [], machines: [], shape: null, newId: () => "x" }, { addViews: [{ look: "back" }] })).toThrow(/3D model/);
  });

  it("moves things by what's seen on the sheet, also on a turned view", () => {
    const was = turnViews(run(plate, {}).sheet);
    const moved = run(plate, { move: [{ id: "dim:overall-x", right: 0, down: 5 }], setViews: { front: { turn: 90 } } });
    expect(moved.edits.views!.front.r).toBe(90);
    const flat = run(plate, { move: [{ id: "dim:overall-x", right: 3, down: 5 }] });
    expect(flat.sheet.dims.find((d) => d.id === "dim:overall-x")!.at).toBeCloseTo(was.dims.find((d) => d.id === "dim:overall-x")!.at + 5);
    const tap = was.notes.find((n) => n.kind === "tap")!;
    const turned = run(plate, { move: [{ id: tap.id, right: 10, down: 0 }] }, moved.edits);
    const a = turnViews(moved.sheet).notes.find((n) => n.id === tap.id)!.at;
    const b = turnViews(turned.sheet).notes.find((n) => n.id === tap.id)!.at;
    expect(b[0] - a[0]).toBeCloseTo(10, 5);
    expect(b[1] - a[1]).toBeCloseTo(0, 5);
  });

  it("refuses ids that aren't there and ticks only real checklist lines", () => {
    expect(() => run(plate, { hide: ["nope"] })).toThrow(/get_drawing/);
    expect(() => run(plate, { remove: ["dim:thickness"] })).toThrow(/hide it/);
    expect(() => run(plate, { tick: ["nope"] })).toThrow(/checklist/);
    expect(() => run(plate, { setTolerance: { tool: [0.1, -0.1] } })).toThrow(/dimension/);
    expect(run(plate, { tick: ["fits"], setTolerance: { "dim:thickness": [0.1, -0.1] } }).edits).toMatchObject({ checks: ["fits"], tol: { "dim:thickness": [0.1, -0.1] } });
  });
});

it("keeps a size in doubt until it's changed or ticked as looked at", () => {
  const doubt: DrawingEdits = { text: { "dim:thickness": "8" }, look: [{ id: "dim:thickness", was: "8" }, { id: "gone:x", was: "42" }] };
  expect(run(plate, { tick: ["fits"] }, doubt).edits.look).toHaveLength(2);
  expect(run(plate, { setText: { "dim:thickness": "8.1" } }, doubt).edits.look).toEqual([{ id: "gone:x", was: "42" }]);
  const done = run(plate, { tick: ["look"] }, doubt).edits;
  expect(done.look).toBeUndefined();
  expect(done.checks ?? []).not.toContain("look");
});

it("tells the tools each hole's place, depth and side, and the pockets", () => {
  const s = drawingSummary(plate, {}, title, { body, machines: ["cnc"], points: true });
  expect(s.holes.find((h) => h.id === "seat")).toMatchObject({ view: "front", diameter_mm: 16.1, depth_mm: 6, opens: "only to the back", fits: "8x16x5 Radial Bearing" });
  expect(s.holes.find((h) => h.id === "bearing")).toMatchObject({ x: 50, y: 30, depth_mm: 5 });
  expect(pockets(plate, body).find((p) => p.from === "front")).toMatchObject({ depth: 5 });
  // Its pocket is drawn with square corners.
  expect(s.checklist!.filter((c) => !c.done).map((c) => c.id)).toEqual(["tool", "tolerances", "fits"]);
  expect(s.corners!.front.length).toBeGreaterThan(3);
  expect(s.overlaps).toEqual([]);
});

it("looks at a part from the sides first angle names", () => {
  const axes = { w: [0, 0, 1], h: [1, 0, 0], o: [0, 0] } as Parameters<typeof lookAxes>[0];
  expect(lookAxes(axes, "back").dir.map((x) => x + 0)).toEqual([0, 0, -1]);
  expect(lookAxes(axes, "top").dir.map((x) => x + 0)).toEqual([0, 1, 0]);
  expect(lookAxes(axes, "left")).toEqual({ dir: [-1, -0, -0], right: [0, 0, 1] });
});

it("draws the sheet as a PNG", async () => {
  const { sheetPng } = await import("./sheetPng");
  const png = await sheetPng(turnViews(run(plate, {}).sheet));
  expect([...png.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  expect(png.length).toBeGreaterThan(10_000);
});
