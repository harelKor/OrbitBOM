import { expect, it } from "vitest";
import { applyEdits, partDrawing, turnViews } from "@/lib/drawing/layout";
import { drawingSvg } from "@/lib/drawing/svg";
import { pocketPlate } from "@/lib/drawing/fixtures/pocketPlate";
import { readPart } from "@/lib/drawing/read";
import { placeOf } from "./places";

const sheet = turnViews(applyEdits(partDrawing(readPart(pocketPlate().body)!, { name: "Plate" }), {}));

it("finds a size's text, and a note's text with the holes its arrows go to", () => {
  const thickness = placeOf(sheet, ["dim:thickness"])!;
  expect(thickness.boxes).toHaveLength(1);
  expect(thickness.holes).toEqual([]);
  const tap = sheet.notes.find((n) => n.kind === "tap")!;
  const taps = placeOf(sheet, [tap.id])!;
  expect(taps.boxes).toHaveLength(1);
  expect(taps.holes).toHaveLength(1 + (tap.more?.length ?? 0));
  // Holes on their own, given twice.
  const hole = sheet.holes[0];
  expect(placeOf(sheet, [hole.id, hole.id])!.holes.length).toBe(sheet.holes.filter((h) => h.id === hole.id).length);
});

it("comes closer to all of it without leaving the sheet or going too close", () => {
  for (const id of [...sheet.dims, ...sheet.notes].map((x) => x.id)) {
    const p = placeOf(sheet, [id])!;
    expect(p.near.x0).toBeGreaterThanOrEqual(0);
    expect(p.near.y0).toBeGreaterThanOrEqual(0);
    expect(p.near.x1).toBeLessThanOrEqual(sheet.sheet.w + 1e-6);
    expect(p.near.y1).toBeLessThanOrEqual(sheet.sheet.h + 1e-6);
    expect(p.near.x1 - p.near.x0).toBeGreaterThanOrEqual(95 - 1e-6);
    for (const b of p.boxes) expect(b.x0 >= p.near.x0 - 1e-6 && b.x1 <= p.near.x1 + 1e-6).toBe(true);
  }
});

it("has no place for a line without one, or one the drawing lost", () => {
  expect(placeOf(sheet, undefined)).toBeNull();
  expect(placeOf(sheet, ["note:gone"])).toBeNull();
});

it("wraps only what is checked, so the window can colour it", () => {
  const plain = drawingSvg(sheet);
  expect(plain).not.toContain("data-qa");
  const marked = drawingSvg(sheet, { checked: new Set(["dim:thickness"]) });
  expect(marked.match(/data-qa="/g)).toHaveLength(1);
  expect(marked).toContain('data-qa="dim:thickness"');
});
