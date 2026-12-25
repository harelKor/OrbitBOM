import { expect, it } from "vitest";
import type { DrawingEdits } from "@/db/schema";
import { extraViews, sides } from "./extra";
import { pocketPlate, POCKET } from "./fixtures/pocketPlate";
import { type Body, type Face, reach, type V3 } from "./brep";
import { applyEdits, dimLine, layoutFor, placeNew, turnViews, withPlace } from "./layout";
import { readPart } from "./read";
import { sectionRight, sectionView } from "./section";
import { drawingSvg } from "./svg";

const { body, mesh } = pocketPlate();
const part = readPart(body)!;
const near = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02;
const xs = (l: [number, number][]) => [Math.min(...l.map((p) => p[0])), Math.max(...l.map((p) => p[0]))];

it("sees holes in a pocket's floor and which open from the back", () => {
  if (part.kind !== "plate") throw new Error(part.kind);
  expect(part.front.holes).toHaveLength(6);
  expect(part.front.holes.filter((h) => h.back).map((h) => h.faceId)).toEqual(["seat"]);
});

it("notes them: one note with an arrow to each M5, the bearing in the pocket, the seat from the back", () => {
  const d = layoutFor(part, { name: "Pocket plate" }, {});
  const tap = d.notes.filter((n) => n.kind === "tap");
  expect(tap).toHaveLength(1);
  expect(tap[0].text).toBe("4× M5 tapped");
  const arrows = [tap[0].leader!, ...(tap[0].more ?? [])];
  const m5 = d.holes.filter((h) => Math.abs(h.d - 4.2) < 0.01);
  expect(arrows).toHaveLength(4);
  for (const h of m5) expect(arrows.some((a) => near(a, h.at))).toBe(true); // at the hole's centre
  const fits = d.notes.filter((n) => n.kind === "fit").map((n) => n.text);
  expect(fits).toHaveLength(2);
  expect(fits.some((t) => t.includes("22.35"))).toBe(true);
  expect(fits.find((t) => t.includes("16.1"))).toMatch(/from the back/);
});

it("cuts through the bearing's axis, lengthwise", () => {
  // Seen from the front (-Y), cut at y = 30: the floor in two pieces with a wall at each end.
  const s = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -30);
  expect([s.w, s.h]).toEqual([100, 10]);
  expect(s.cut).toHaveLength(2);
  const [left, right] = s.cut.map(xs).sort((a, b) => a[0] - b[0]);
  // The bearing hole is its true Ø22.35, not the mesh's flats.
  expect(right[0] - left[1]).toBeCloseTo(22.35, 2);
  expect(s.cut[0].length).toBeLessThanOrEqual(7);
  expect(s.holes).toEqual([]); // none end on
});

it("puts round faces on their true size when it cuts between the mesh's corners", () => {
  // The M5 beside the pocket at (10, 10), a hair off its axis: 2·√(2.1² − 0.3²).
  const s = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -10.3);
  const x = s.cut.flat().map((p) => p[0] + s.o[0]).filter((v) => Math.abs(v - 10) < 3);
  expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(2 * Math.sqrt(2.1 ** 2 - 0.3 ** 2), 2);
});

it("draws only what can be seen behind the cut", () => {
  const s = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -30);
  // The M5 at (90, 50) is behind solid material: no line at its sides.
  const at = (x: number) => s.lines.some((l) => l.every((p) => Math.abs(p[0] + s.o[0] - x) < 0.05) && l.length > 1);
  expect(at(87.9)).toBe(false);
  expect(at(92.1)).toBe(false);
  // The pocket's far wall shows its top edge between the cut walls.
  expect(s.lines.some((l) => l.every((p) => Math.abs(p[1] - 10) < 0.01) && xs(l)[1] - xs(l)[0] > 59)).toBe(true);
});

it("cuts flat through the pocket and keeps the holes to dimension", () => {
  // From above at the middle of the floor: the seat (6 deep from the back) is cut too.
  const s = sectionView(mesh, body, [0, 0, 1], [1, 0, 0], 3);
  expect(s.cut).toHaveLength(7); // the outline and six holes
  expect(s.holes.map((h) => h.d).sort((a, b) => a - b)).toEqual([4.2, 4.2, 4.2, 4.2, 16.1, 22.35]);
  expect(near(s.holes.find((h) => h.d === 22.35)!.at, POCKET.bearing)).toBe(true);
});

it("refuses a plane that misses the part", () => {
  expect(() => sectionView(mesh, body, [0, 0, 1], [1, 0, 0], 40)).toThrow();
});

it("turns the view the way the camera is", () => {
  expect(sectionRight([0, -1, 0], [0.9, 0.1, 0.3])).toEqual([1, 0, 0]);
  expect(sectionRight([0, 0, 1], [-0.2, 0.9, 0]).map((c) => Math.round(c) + 0)).toEqual([0, 1, 0]);
});

it("lays the section on the sheet: hatched, named, with its cutting line on the front view", () => {
  const s = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -30);
  const extra: DrawingEdits["extra"] = [{ key: "addx", dir: [0, -1, 0], right: [1, 0, 0], sec: { ...s, name: "A", rev: "r" } }];
  const edits: DrawingEdits = { extra, views: { addx: { cx: 150, cy: 120, s: 1 } } };
  const d = turnViews(applyEdits(layoutFor(part, { name: "Pocket plate" }, edits, extraViews(null, extra)), edits));
  expect(d.notes.find((n) => n.kind === "section")?.text).toContain("Section A-A");
  // Its corners and straight sides can be dimensioned, a round cut keeps its circle.
  expect(d.edges.filter((e) => e.view === "addx").length).toBeGreaterThanOrEqual(8);
  expect(sides([[0, 0], [10, 0], [10, 5], [0, 5], [0, 0]])).toHaveLength(4);
  const ring = Array.from({ length: 25 }, (_, i): [number, number] => [Math.cos((i * Math.PI) / 12), Math.sin((i * Math.PI) / 12)]);
  expect(sides(ring)).toEqual([ring]);
  // The bearing's sides, the cut face's own outline, are drawn.
  const bore = d.lines.filter((l) => l.view === "addx" && l.stroke === "visible" && l.pts.some((p, i) => i && Math.abs(p[0] - l.pts[i - 1][0]) < 0.01 && Math.abs(Math.abs(p[1] - l.pts[i - 1][1]) - 5) < 0.02));
  expect(bore.length).toBeGreaterThanOrEqual(2);
  expect(d.letters?.map((l) => l.text)).toEqual(["A", "A"]);
  expect(d.snaps.some((x) => x.view === "addx")).toBe(true); // it can be dimensioned
  expect(d.lines.filter((l) => l.view === "addx" && l.stroke === "thin").length).toBeGreaterThan(5);
  expect(drawingSvg(d)).toContain("Section A-A");
});

it("puts a view added in the editor in free space, not over the others", () => {
  const cut = sectionView(mesh, body, [0, -1, 0], [1, 0, 0], -30);
  const add = (edits: DrawingEdits, key: string) => {
    const all: DrawingEdits = { ...edits, extra: [...(edits.extra ?? []), { key, dir: [0, -1, 0], right: [1, 0, 0], sec: { ...cut, name: key === "adda" ? "A" : "B" } }] };
    const x = extraViews(body, all.extra).find((v) => v.key === key)!;
    return { ...all, views: withPlace(part, { name: "P" }, edits, extraViews(body, edits.extra), x) };
  };
  // Arranged by hand: the front view stays where it was put, and the new one clears its sizes too.
  const front = { cx: 165, cy: 85, s: 1.6 };
  const placed = add({ views: { front } }, "adda");
  expect(placed.views!.front).toEqual(front);
  const now = layoutFor(part, { name: "P" }, placed, extraViews(body, placed.extra));
  const own = now.views.find((v) => v.key === "adda")!;
  for (const m of now.dims.map(dimLine)) expect(own.x < m.x1 && m.x0 < own.x + own.w * own.s && own.y < m.y1 && m.y0 < own.y + own.h * own.s).toBe(false);

  let edits: DrawingEdits = {};
  for (const key of ["adda", "addb"]) {
    edits = add(edits, key);
    const d = turnViews(applyEdits(layoutFor(part, { name: "P" }, edits, extraViews(body, edits.extra)), edits));
    const boxes = d.views.map((v) => ({ key: v.key, x0: v.x, y0: v.y, x1: v.x + v.w * v.s, y1: v.y + v.h * v.s }));
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect([a.key, b.key, a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1]).toEqual([a.key, b.key, false]);
    expect(boxes.every((b) => b.x0 >= 10 && b.y0 >= 10 && b.x1 <= 287 && b.y1 <= 200)).toBe(true);
  }
  // A sheet with a view over all of it: still on the sheet.
  const full = turnViews(applyEdits(layoutFor(part, { name: "P" }, { views: { front: { cx: 148, cy: 105, s: 2.7 } } }), {}));
  const at = placeNew(full, extraViews(body, edits.extra)[0]);
  expect([at.cx > 10 && at.cx < 287, at.cy > 10 && at.cy < 200, at.s > 0]).toEqual([true, true, true]);
});

it("reads a round plate's true size though no point of its rim is outermost", () => {
  const [r, n] = [12.05, 63]; // a point every 0.1 rad, as the kept edges have
  const circle = (R: number, z: number, turn: number) => Array.from({ length: n + 1 }, (_, i): V3 => [R * Math.cos((2 * Math.PI * (i % n)) / n + turn), R * Math.sin((2 * Math.PI * (i % n)) / n + turn), z]);
  for (const turn of [0, 0.013, 0.05, 0.7]) {
    const washer: Body = {
      id: "w", name: "Washer",
      faces: [
        ...[0, 3].map((z): Face => ({ id: `f${z}`, type: "PLANE", area: Math.PI * (r * r - 16), concave: false, dir: [0, 0, 1], out: [0, 0, z ? 1 : -1], loops: 2, center: [0, 0, z] })),
        { id: "rim", type: "CYLINDER", area: 2 * Math.PI * r * 3, concave: false, dir: [0, 0, 1], radius: r, loops: 2, center: [0, 0, 1.5] },
        { id: "hole", type: "CYLINDER", area: 2 * Math.PI * 4 * 3, concave: true, dir: [0, 0, 1], radius: 4, loops: 2, center: [0, 0, 1.5] },
      ],
      edges: [0, 3].flatMap((z) => [circle(r, z, turn), circle(4, z, turn)]),
    };
    const d = layoutFor(readPart(washer)!, { name: "Washer" }, {});
    expect(d.dims.filter((x) => /overall/.test(x.id)).map((x) => x.text)).toEqual(["24.1", "24.1"]);
    // Halves of the rim, each its own edge, as Onshape sends some: still the same.
    const halves = washer.edges.flatMap((e) => [e.slice(0, 32), e.slice(31)]);
    expect(reach(halves, [1, 0, 0]).map((x) => Math.round(x * 100) / 100)).toEqual([-12.05, 12.05]);
  }
  // Straight edges and corners stay where they are.
  expect(reach([[[0, 0, 0], [5, 5, 0], [10, 0, 0], [5, -5, 0], [0, 0, 0]]], [0, 1, 0])).toEqual([-5, 5]);
});
