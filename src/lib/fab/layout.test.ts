import { ShapeUtils, Vector2 } from "three";
import { describe, expect, it } from "vitest";
import { loopEntities } from "@/lib/drawing/dxf";
import { pocketPlate } from "@/lib/drawing/fixtures/pocketPlate";
import { advisePlate, cornerOf, flattenMesh, footprint, keptLayout, layoutBox, layoutClashes, layoutSig, nestParts, placementMatrix, placePoint, polygonArea, sheetLoops, suggestRemoval, type FlatPart, type Placement } from "./layout";

type V = [number, number, number];
// A 200 × 100 × 6 plate with a 100 × 50 pocket 3mm deep in its top face, as triangles (mm).
function pocketedPlate(): V[][] {
  const quad = (a: V, b: V, c: V, d: V): V[][] => [[a, b, c], [a, c, d]];
  const rect = (x0: number, y0: number, x1: number, y1: number, z: number) => quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
  return [
    ...rect(0, 0, 200, 100, 0),
    // top face around the pocket (50..150, 25..75)
    ...rect(0, 0, 200, 25, 6),
    ...rect(0, 75, 200, 100, 6),
    ...rect(0, 25, 50, 75, 6),
    ...rect(150, 25, 200, 75, 6),
    ...rect(50, 25, 150, 75, 3), // pocket floor
    ...quad([0, 0, 0], [200, 0, 0], [200, 0, 6], [0, 0, 6]),
    ...quad([0, 100, 0], [200, 100, 0], [200, 100, 6], [0, 100, 6]),
    ...quad([0, 0, 0], [0, 100, 0], [0, 100, 6], [0, 0, 6]),
    ...quad([200, 0, 0], [200, 100, 0], [200, 100, 6], [200, 0, 6]),
  ];
}

// Tilt it (rotations about X then Z), flip it upside down when asked, move it, and pack as metres.
function mesh(tris: V[][], flip: boolean) {
  const [a, b] = [0.7, 1.1];
  const tx = (p: V): V => {
    let [x, y, z] = p;
    if (flip) [y, z] = [-y, -z];
    [y, z] = [y * Math.cos(a) - z * Math.sin(a), y * Math.sin(a) + z * Math.cos(a)];
    [x, y] = [x * Math.cos(b) - y * Math.sin(b), x * Math.sin(b) + y * Math.cos(b)];
    return [x + 37, y - 12, z + 400];
  };
  const pos: number[] = [];
  for (const t of tris) for (const p of t) pos.push(...tx(p).map((n) => n / 1000));
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(pos.map((_, i) => i).filter((i) => i < pos.length / 3)), raw: tris.flat().map(tx) };
}

const apply = (m: number[], p: V): V => [0, 1, 2].map((r) => m[r * 4] * p[0] + m[r * 4 + 1] * p[1] + m[r * 4 + 2] * p[2] + m[r * 4 + 3]) as V;
const det3 = (m: number[]) =>
  m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);

describe("flattenMesh", () => {
  for (const flip of [false, true]) {
    it(`lays a tilted pocketed plate flat, pockets up${flip ? " (modelled upside down)" : ""}`, () => {
      const { positions, indices, raw } = mesh(pocketedPlate(), flip);
      const g = flattenMesh(positions, indices)!;
      expect(g.w).toBeCloseTo(200, 1);
      expect(g.h).toBeCloseTo(100, 1);
      expect(g.thickness).toBeCloseTo(6, 1);
      expect(det3(g.flatten)).toBeCloseTo(1, 4);
      const flat = raw.map((p) => apply(g.flatten, p));
      expect(Math.min(...flat.map((p) => p[2]))).toBeCloseTo(0, 1);
      expect(Math.max(...flat.map((p) => p[2]))).toBeCloseTo(6, 1);
      // The pocket floor sits at Z = 3 and nothing else between: the pocket opens upward.
      const pocket = flat.filter((p) => p[2] > 1 && p[2] < 5);
      expect(pocket.length).toBeGreaterThan(0);
      pocket.forEach((p) => expect(p[2]).toBeCloseTo(3, 1));
      expect(g.outline.length).toBe(4);
      expect(g.plate).toBe(true);
    });
  }
});

it("keeps every hole of a plate however it's tilted", () => {
  // Rows of holes give long thin facets, whose normals are mostly the rounding of their corners.
  const [W, H, T] = [400, 60, 6];
  const outer: [number, number][] = [[0, 0], [W, 0], [W, H], [0, H]];
  const rims = Array.from({ length: 40 }, (_, i) =>
    Array.from({ length: 18 }, (_, k): [number, number] => [12 + 9.6 * i + 2.5 * Math.cos((k * Math.PI) / 9), (i % 2 ? 8 : 52) + 2.5 * Math.sin((k * Math.PI) / 9)]),
  );
  const flat = [outer, ...rims].flat();
  const tris: V[][] = [];
  for (const f of ShapeUtils.triangulateShape(outer.map((p) => new Vector2(...p)), rims.map((r) => r.map((p) => new Vector2(...p)))))
    for (const z of [0, T]) tris.push(f.map((i): V => [...flat[i], z]));
  for (const loop of [outer, ...rims])
    loop.forEach((p, i) => {
      const q = loop[(i + 1) % loop.length];
      tris.push([[...p, 0], [...q, 0], [...q, T]], [[...p, 0], [...q, T], [...p, T]]);
    });

  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const turnAbout = (axis: number, a: number, p: V): V => {
    const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
    const out: V = [...p];
    out[i] = p[i] * Math.cos(a) - p[j] * Math.sin(a);
    out[j] = p[i] * Math.sin(a) + p[j] * Math.cos(a);
    return out;
  };
  const indices = Uint32Array.from({ length: tris.length * 3 }, (_, i) => i);
  const wrong: string[] = [];
  for (let k = 0; k < 60; k++) {
    const turns = [0, 1, 2].map(() => random() * 2 * Math.PI);
    const move = [random() * 900 - 450, random() * 900 - 450, random() * 600];
    const pts = tris.flat().map((p) => turns.reduce((q, a, axis) => turnAbout(axis, a, q), p).map((v, i) => (v + move[i]) / 1000));
    const g = flattenMesh(Float32Array.from(pts.flat()), indices)!;
    const area = Math.abs(polygonArea(g.outline));
    if (g.holes.length !== 40 || Math.abs(area - W * H) > 5 || Math.abs(g.w - W) > 0.01) wrong.push(`${k}: ${g.holes.length} holes, outline ${area.toFixed(0)} mm², ${g.w.toFixed(2)} long`);
  }
  expect(wrong).toEqual([]);
}, 30_000); // sixty plates: slow on a busy machine

describe("flattenMesh with a chosen face down", () => {
  it("puts the pocketed face down when asked (Flip), still right-handed", () => {
    const { positions, indices, raw } = mesh(pocketedPlate(), false);
    const auto = flattenMesh(positions, indices)!;
    const up: V = [-auto.down[0], -auto.down[1], -auto.down[2]];
    const g = flattenMesh(positions, indices, up)!;
    expect(g.thickness).toBeCloseTo(6, 1);
    expect(det3(g.flatten)).toBeCloseTo(1, 4);
    const flat = raw.map((p) => apply(g.flatten, p));
    // The pocket now opens downward: its floor is 3mm above the sheet, under the old back face.
    expect(Math.min(...flat.map((p) => p[2]))).toBeCloseTo(0, 1);
    flat.filter((p) => p[2] > 1 && p[2] < 5).forEach((p) => expect(p[2]).toBeCloseTo(3, 1));
    g.down.forEach((d, i) => expect(d).toBeCloseTo(up[i], 4));
  });

  it("lays the plate on one of its edges when that face is picked", () => {
    const { positions, indices } = mesh(pocketedPlate(), false);
    const auto = flattenMesh(positions, indices)!;
    // The face along the plate's 200mm side: its normal is the auto frame's −V, back in Part Studio axes.
    const f = auto.flatten;
    const side: V = [-f[4], -f[5], -f[6]];
    const g = flattenMesh(positions, indices, side)!;
    expect(g.thickness).toBeCloseTo(100, 0);
    expect(g.plate).toBe(false);
  });
});

// A solid of boxes standing on or over the sheet (x0, y0, z0, x1, y1, z1), closed on every side.
function boxes(list: number[][]): V[][] {
  const out: V[][] = [];
  for (const [x0, y0, z0, x1, y1, z1] of list) {
    const quad = (a: V, b: V, c: V, d: V) => out.push([a, b, c], [a, c, d]);
    quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0]);
    quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
    quad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
    quad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
  }
  return out;
}

describe("a part's whole shadow is its outline", () => {
  it("keeps a corner stepped back from the face on the sheet", () => {
    // 200 × 100 × 6, and a 30 × 20 tab beside it that only starts 3 mm up (as Blitzer's side plates have).
    const { positions, indices } = mesh(boxes([[0, 0, 0, 200, 100, 6], [200, 0, 3, 230, 20, 6]]), false);
    const g = flattenMesh(positions, indices)!;
    expect(g.w).toBeCloseTo(230, 1);
    expect(polygonArea(g.outline)).toBeCloseTo(200 * 100 + 30 * 20, -1);
    expect(Math.max(...g.outline.map((p) => p[0]))).toBeCloseTo(230, 1);
  });

  it("cuts only the holes that go right through", () => {
    // Two square holes; the second one stops 2 mm short of the top.
    const [W, H, T, floor] = [200, 100, 6, 4];
    const square = (x: number, y: number): [number, number][] => [[x, y], [x + 40, y], [x + 40, y + 40], [x, y + 40]];
    const outer: [number, number][] = [[0, 0], [W, 0], [W, H], [0, H]];
    const face = (holes: [number, number][][], z: number) => {
      const flat = [outer, ...holes].flat();
      return ShapeUtils.triangulateShape(outer.map((p) => new Vector2(...p)), holes.map((h) => h.map((p) => new Vector2(...p)))).map((f) => f.map((i): V => [...flat[i], z]));
    };
    const wall = (loop: [number, number][], z0: number, z1: number) => loop.flatMap((p, i): V[][] => {
      const q = loop[(i + 1) % loop.length];
      return [[[...p, z0], [...q, z0], [...q, z1]], [[...p, z0], [...q, z1], [...p, z1]]];
    });
    const [open, blind] = [square(30, 25), square(130, 37)];
    const [a, b, d, e] = blind;
    const solid = [...face([open, blind], 0), ...face([open], T), ...wall(outer, 0, T), ...wall(open, 0, T), ...wall(blind, 0, floor), [a, b, d].map((p): V => [...p, floor]), [a, d, e].map((p): V => [...p, floor])];
    const { positions, indices } = mesh(solid, false);
    const down = flattenMesh(positions, indices)!.down;
    for (const side of [down, down.map((n) => -n) as V]) {
      const g = flattenMesh(positions, indices, side)!;
      expect(g.holes.map((h) => Math.round(Math.abs(polygonArea(h))))).toEqual([1600]);
      expect(polygonArea(g.outline)).toBeCloseTo(W * H, -1);
    }
  });
});

describe("nesting by the real outline", () => {
  const shaped = (id: string, outline: [number, number][], quantity: number, holes: [number, number][][] = []): FlatPart => ({
    partId: id, name: id, quantity, w: Math.max(...outline.map((p) => p[0])), h: Math.max(...outline.map((p) => p[1])), thickness: 6, outline, holes, plate: true,
    flatten: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], down: [0, 0, -1],
  });
  const round = (cx: number, cy: number, r: number) => Array.from({ length: 48 }, (_, i): [number, number] => [cx + r * Math.cos((i * Math.PI) / 24), cy + r * Math.sin((i * Math.PI) / 24)]);
  const gusset = shaped("gusset", [[0, 0], [100, 0], [0, 100]], 6);
  const angle = shaped("angle", [[0, 0], [160, 0], [160, 30], [30, 30], [30, 120], [0, 120]], 4);
  const disc = shaped("disc", round(40, 40, 40), 5);
  const ring = shaped("ring", round(100, 100, 100), 1, [round(100, 100, 85)]);
  const parts = [gusset, angle, disc, ring];

  // Measured apart from the nester: points every 2 mm along each edge, to the others' sides.
  const nearest = (list: FlatPart[], placements: Placement[]) => {
    const by = new Map(list.map((p) => [p.partId, p]));
    const loops = placements.map((pl) => by.get(pl.partId)!.outline.map((p) => placePoint(p, pl)));
    const sides = loops.map((l) => l.map((a, i) => [a, l[(i + 1) % l.length]]));
    const points = sides.map((l) => l.flatMap(([a, b]) => {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      return Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }));
    const toSide = ([x, y]: number[], [a, b]: number[][]) => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy);
    };
    const apart = (i: number, j: number) => points[i].reduce((m, p) => sides[j].reduce((n, s) => Math.min(n, toSide(p, s)), m), Infinity);
    return placements.map((_, i) => Math.min(...placements.flatMap((__, j) => (i === j ? [] : [apart(i, j), apart(j, i)]))));
  };

  it("leaves just the gap between edges, inside the margin, on less sheet than rectangles take", () => {
    const nest = nestParts(parts, { sheetW: 500, gap: 8, margin: 10 });
    expect(nest.unplaced).toEqual([]);
    expect(nest.placements).toHaveLength(16);
    const near = nearest(parts, nest.placements);
    for (const d of near) expect(d).toBeGreaterThan(7.9);
    // Nearly every copy touches the gap: none stands off for no reason.
    expect(near.filter((d) => d < 8.6).length).toBeGreaterThan(12);
    expect(layoutClashes(parts, nest.placements, { gap: 8, sheet: [500, 0] }).size).toBe(0);
    const box = layoutBox(parts, nest.placements);
    expect(box.x0).toBeGreaterThan(9.94);
    expect(box.y0).toBeGreaterThan(9.94);
    expect(box.x1).toBeLessThan(490.06);
    const plain = nestParts(parts.map(({ partId, w, h, quantity }) => ({ partId, w, h, quantity })), { sheetW: 500, gap: 8, margin: 10 });
    expect(nest.width * nest.height).toBeLessThan(0.9 * plain.width * plain.height);
  });

  it("puts two gussets on a piece their rectangles don't fit", () => {
    const two = [{ ...gusset, quantity: 2 }];
    const { advice, nest } = advisePlate(two, [{ size: "p150x140", label: "150×140", share: "", x: 150, y: 140, count: 1 }]);
    expect(advice.piece?.size).toBe("p150x140");
    expect(nest.placements).toHaveLength(2);
    expect(Math.min(...nearest(two, nest.placements))).toBeGreaterThan(7.9);
  });

  it("never lays a part in another's hole by itself, and lets a member do it when the gap holds", () => {
    const small = { ...disc, quantity: 1 };
    const nest = nestParts([ring, small], { sheetW: 400 });
    const [r, d] = ["ring", "disc"].map((id) => nest.placements.find((p) => p.partId === id)!);
    const middle = (p: FlatPart, pl: Placement) => placePoint([p.w / 2, p.h / 2], pl);
    expect(Math.hypot(middle(ring, r)[0] - middle(disc, d)[0], middle(ring, r)[1] - middle(disc, d)[1])).toBeGreaterThan(140);
    const at = (x: number, y: number) => layoutClashes([ring, small], [{ partId: "ring", copy: 0, x: 0, y: 0, rotation: 0 }, { partId: "disc", copy: 0, x, y, rotation: 0 }], { gap: 8 }).size;
    expect(at(60, 60)).toBe(0); // in the middle: 45 mm all round
    expect(at(100, 60)).toBe(2); // 5 mm from the hole's edge
    expect(at(150, 60)).toBe(2); // across the ring
    expect(at(210, 60)).toBe(0); // beside it
  });

  it("calls copies too close by their edges, not their rectangles, at any turn", () => {
    const pair = (x: number, y: number) => layoutClashes([gusset], [{ partId: "gusset", copy: 0, x: 0, y: 0, rotation: 0 }, { partId: "gusset", copy: 1, x, y, rotation: 180 }], { gap: 8 }).size;
    // Slope to slope: x + y = 200 would touch at 100 + 100; 8 mm apart is 11.3 more along both.
    expect(pair(106, 106)).toBe(0);
    expect(pair(105, 105)).toBe(2);
    const turned = layoutBox([gusset], [{ partId: "gusset", copy: 0, x: 0, y: 0, rotation: 45 }]);
    expect(turned.x1 - turned.x0).toBeCloseTo(141.4, 1);
    expect(turned.y1 - turned.y0).toBeCloseTo(70.7, 1);
  });
});

describe("nesting", () => {
  const part = (id: string, w: number, h: number, quantity: number): FlatPart => ({
    partId: id, name: id, quantity, w, h, thickness: 6, outline: [], holes: [], plate: true,
    flatten: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    down: [0, 0, -1],
  });
  const parts = [part("a", 200, 100, 2), part("b", 120, 80, 3), part("c", 300, 40, 1)];

  it("places every copy apart by the gap, inside the margin", () => {
    const nest = nestParts(parts, { sheetW: 500, gap: 8, margin: 10 });
    expect(nest.unplaced).toHaveLength(0);
    expect(nest.placements).toHaveLength(6);
    const boxes = nest.placements.map((p) => {
      const pt = parts.find((x) => x.partId === p.partId)!;
      const [x, y] = cornerOf(pt, p);
      const [w, h] = footprint(pt, p.rotation);
      return { x, y, w, h };
    });
    for (const b of boxes) {
      expect(b.x).toBeGreaterThanOrEqual(10 - 1e-6);
      expect(b.x + b.w).toBeLessThanOrEqual(490 + 1e-6);
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        const apart = a.x + a.w + 8 <= b.x + 1e-6 || b.x + b.w + 8 <= a.x + 1e-6 || a.y + a.h + 8 <= b.y + 1e-6 || b.y + b.h + 8 <= a.y + 1e-6;
        expect(apart).toBe(true);
      }
  });

  it("composes T · Rz · flatten so a turned copy lands on its box", () => {
    const pt = part("a", 200, 100, 1);
    for (const rotation of [0, 90, 180, 270] as const) {
      const pl = { x: 0, y: 0, rotation };
      const [cx, cy] = cornerOf(pt, pl);
      const moved = { x: pl.x + 50 - cx, y: pl.y + 70 - cy, rotation };
      const m = placementMatrix(pt, moved);
      const corners = [[0, 0, 0], [200, 0, 0], [200, 100, 0], [0, 100, 0]].map((p) => apply(m, p as V));
      expect(Math.min(...corners.map((c) => c[0]))).toBeCloseTo(50);
      expect(Math.min(...corners.map((c) => c[1]))).toBeCloseTo(70);
    }
  });

  it("places a copy turned by any angle on its box", () => {
    const pt = part("a", 200, 100, 1);
    for (const rotation of [5, -37, 123.5]) {
      const pl = { x: 300, y: -40, rotation };
      const [cx, cy] = cornerOf(pt, pl);
      const [fw, fh] = footprint(pt, rotation);
      const m = placementMatrix(pt, pl);
      const corners = [[0, 0, 0], [200, 0, 0], [200, 100, 0], [0, 100, 0]].map((p) => apply(m, p as V));
      expect(Math.min(...corners.map((c) => c[0]))).toBeCloseTo(cx);
      expect(Math.min(...corners.map((c) => c[1]))).toBeCloseTo(cy);
      expect(Math.max(...corners.map((c) => c[0]))).toBeCloseTo(cx + fw);
      expect(Math.max(...corners.map((c) => c[1]))).toBeCloseTo(cy + fh);
      expect(det3(m)).toBeCloseTo(1, 6);
    }
  });

  it("recommends the smallest stock piece that fits", () => {
    const pieces = [
      { size: "f12", label: "500×900", share: "Full", x: 500, y: 900, count: 1 },
      { size: "f6", label: "500×450", share: "½", x: 500, y: 450, count: 2 },
      { size: "p200x200", label: "200×200", share: "", x: 200, y: 200, count: 4 },
      { size: "p600x600", label: "600×600", share: "", x: 600, y: 600, count: 0 },
    ];
    const { advice, nest } = advisePlate(parts, pieces);
    expect(advice.piece?.size).toBe("f6");
    expect(nest.unplaced).toHaveLength(0);
    const tooBig = advisePlate([part("x", 450, 450, 4)], pieces);
    expect(tooBig.advice.piece).toBeNull();
    expect(tooBig.advice.sheetsNeeded).toBe(4);
  });
});

describe("layoutSig", () => {
  const parts = [{ partId: "a", down: [0, 0, -1], rev: "h1" }, { partId: "b", down: [0, 0, -1], rev: "h2" }];
  const at = [{ partId: "a", copy: 0, x: 10, y: 10, rotation: 0 }, { partId: "b", copy: 0, x: 200.0004, y: 10, rotation: -90 }];
  const sig = layoutSig(parts, at);

  it("is the same for the same layout, in any order", () => {
    expect(layoutSig([...parts].reverse(), [{ ...at[1], x: 200, rotation: 270 }, at[0]])).toBe(sig);
  });

  it("changes with a move, a turn, a flip, a new shape or a part gone", () => {
    const others = [
      layoutSig(parts, [{ ...at[0], x: 11 }, at[1]]),
      layoutSig(parts, [{ ...at[0], rotation: 5 }, at[1]]),
      layoutSig([{ ...parts[0], down: [0, 0, 1] }, parts[1]], at),
      layoutSig([{ ...parts[0], rev: "h9" }, parts[1]], at),
      layoutSig(parts, [at[0]]),
    ];
    expect(new Set([sig, ...others]).size).toBe(6);
  });
});

describe("suggestRemoval", () => {
  const p = (partId: string, w: number, h: number, quantity = 1) => ({ partId, w, h, quantity });
  const sheet = [{ w: 500, h: 300 }];

  it("says nothing when it all fits", () => {
    expect(suggestRemoval([p("a", 200, 200)], sheet)).toBeNull();
    expect(suggestRemoval([p("a", 200, 200)], [])).toBeNull();
  });

  it("picks the smallest part that makes the rest fit", () => {
    // Two 230 × 270 fill the sheet; the 100 × 100 is the one too many, not a big one.
    expect(suggestRemoval([p("a", 230, 270), p("b", 230, 270), p("small", 100, 100)], sheet)).toEqual({ partId: "small", fits: true });
    // Taking the small one out isn't enough here: one of the big ones has to go.
    expect(suggestRemoval([p("a", 230, 270), p("b", 230, 270), p("c", 230, 260), p("small", 20, 20)], [{ w: 500, h: 330 }])).toEqual({ partId: "c", fits: true });
  });

  it("names the part no sheet holds, turned either way", () => {
    expect(suggestRemoval([p("a", 200, 200), p("long", 290, 30), p("huge", 900, 50)], [{ w: 300, h: 500 }])).toEqual({ partId: "huge", fits: true });
    expect(suggestRemoval([p("huge", 900, 50), p("huge2", 900, 60), p("a", 100, 100)], sheet)).toEqual({ partId: "huge2", fits: false });
  });

  it("still names one when no single part is enough", () => {
    expect(suggestRemoval([p("a", 230, 270, 2), p("b", 230, 270, 3), p("c", 230, 270, 2)], sheet)).toEqual({ partId: "b", fits: false });
  });

  it("is quick on a big batch", () => {
    const many = Array.from({ length: 30 }, (_, i) => p(`p${i}`, 60 + i * 3, 40 + i * 2, 3));
    const at = performance.now();
    expect(suggestRemoval(many, [{ w: 900, h: 500 }, { w: 500, h: 450 }])).not.toBeNull();
    expect(performance.now() - at).toBeLessThan(3000);
  });
});

describe("sheetLoops", () => {
  it("puts every placed copy's outline and holes where it sits on the sheet", () => {
    const square = { outline: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][], holes: [[[4, 4], [6, 4], [6, 6], [4, 6]]] as [number, number][][] };
    const loops = sheetLoops(new Map([["a", square]]), [
      { partId: "a", copy: 0, x: 0, y: 0, rotation: 0 },
      { partId: "a", copy: 1, x: 100, y: 50, rotation: 90 },
      { partId: "gone", copy: 0, x: 0, y: 0, rotation: 0 },
    ]);
    expect(loops).toHaveLength(4);
    expect(loops[2][1][0]).toBeCloseTo(100, 6);
    expect(loops[2][1][1]).toBeCloseTo(60, 6); // (10, 0) turned 90° lands at (0, 10), then moved
  });
});

describe("keptLayout", () => {
  const p = (partId: string, w: number, h: number, quantity = 1) => ({ partId, w, h, quantity });
  const parts = [p("a", 200, 100, 2)];
  const at = (x: number, copy = 0) => ({ partId: "a", copy, x, y: 10, rotation: 0 });
  const saved = { gap: 8, sheet: [500, 300] as [number, number], placements: [at(10), at(218, 1)] };

  it("keeps a layout moved by hand while it holds the batch's copies", () => {
    expect(keptLayout(parts, saved)).toBe(saved.placements);
    // Saved before the sheet was kept too.
    expect(keptLayout(parts, { gap: 8, placements: saved.placements })).toBe(saved.placements);
    expect(keptLayout([p("a", 200, 100, 3)], saved)).toBeNull();
    expect(keptLayout([p("b", 200, 100, 2)], saved)).toBeNull();
    expect(keptLayout(parts, null)).toBeNull();
  });

  it("drops it once a part that grew hits another or the sheet's edge", () => {
    expect([...layoutClashes([p("a", 250, 100, 2)], saved.placements, { gap: 8, sheet: saved.sheet })].sort()).toEqual(["a#0", "a#1"]);
    expect(keptLayout([p("a", 250, 100, 2)], saved)).toBeNull();
    expect(keptLayout([p("a", 200, 295, 2)], saved)).toBeNull();
    // A sheet as long as it takes has no top.
    expect(keptLayout([p("a", 200, 295, 2)], { ...saved, sheet: [500, 0] })).toBe(saved.placements);
  });

  it("keeps the clashes a member saw and left", () => {
    const tight = [at(10), at(212, 1)];
    expect(keptLayout(parts, { ...saved, placements: tight })).toBeNull();
    expect(keptLayout(parts, { ...saved, placements: tight, clashes: ["a#0", "a#1"] })).toBe(tight);
  });
});

it("keeps a round hole round in the Layout DXF, wherever the part is on the robot", () => {
  const { mesh } = pocketPlate();
  // Turned a bit about Z, so no corner lands on a round number.
  const [c, s] = [Math.cos(0.4), Math.sin(0.4)];
  const positions = mesh.positions.map((_, i, a) => (i % 3 === 0 ? a[i] * c - a[i + 1] * s + 0.31 : i % 3 === 1 ? a[i - 1] * s + a[i] * c - 0.17 : a[i]));
  const g = flattenMesh(positions, mesh.indices)!;
  expect(g.holes.length).toBeGreaterThan(2);
  for (const h of g.holes) expect(loopEntities(h).map((e) => e.type)).toEqual(["circle"]);
});
