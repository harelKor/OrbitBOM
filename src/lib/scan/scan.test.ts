import { describe, expect, it } from "vitest";
import { cutOut, type Cut } from "./cut";
import { couldBe, fitShapes, footprint, type Indexed } from "./fit";
import { BLACK, CELLS, CODES, MAT_COLOUR, MATS } from "./mat";
import { judge, type ScanPart } from "./parts";
import { ground, locate, type Camera } from "./pose";
import { placeOf, sumUp } from "./record";
import { packMesh, packSkin, readShape, unpackMesh, unpackSkin, type LightMesh } from "./shape";
import { boreOf, measure, misfit, mm, sizeOf } from "./size";
import { findTags, greyOf } from "./tags";
import { rotation } from "./maths";

// The A4 mat with flat parts lying on it, as a camera half a metre away and slightly aside sees it.
const [W, H] = [1280, 720];
const A4 = MATS[0];
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const PINK = hex(MAT_COLOUR);

function camera(tilt: number, turn: number, far: number): Camera {
  // The sheet's middle in the picture's middle; y runs up the sheet (pose.ts).
  const r = rotation(tilt, 0, 0);
  const z = rotation(0, 0, turn);
  const flip = [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const mul = (a: number[], b: number[]) => [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]));
  const R = mul(mul(r, flip), z);
  const m = [A4.w / 2, -A4.h / 2, 0];
  const t = [0, 1, 2].map((i) => -(R[i * 3] * m[0] + R[i * 3 + 1] * m[1])) as [number, number, number];
  t[2] += far;
  const eye = [0, 1, 2].map((j) => -(R[j] * t[0] + R[3 + j] * t[1] + R[6 + j] * t[2])) as [number, number, number];
  return { f: 1150, cx: W / 2, cy: H / 2, k1: 0, r: R, t, eye } as Camera;
}

function sheet(x: number, y: number): number[] {
  if (x < 0 || y < 0 || x > A4.w || y > A4.h) return [120, 95, 70];
  const l = A4.line;
  if (x > l.x && x < l.x + l.w && y > l.y && y < l.y + l.h) return [255, 255, 255];
  for (let n = 0; n < A4.at.length; n++) {
    const [u, v] = [x - A4.at[n][0], y - A4.at[n][1]];
    if (u < 0 || v < 0 || u > A4.tag || v > A4.tag) continue;
    const cell = (A4.tag * BLACK) / CELLS;
    const [c, r] = [Math.floor((u - (A4.tag * (1 - BLACK)) / 2) / cell), Math.floor((v - (A4.tag * (1 - BLACK)) / 2) / cell)];
    if (c < 0 || r < 0 || c >= CELLS || r >= CELLS) return [255, 255, 255];
    const white = c > 0 && r > 0 && c < CELLS - 1 && r < CELLS - 1 && CODES[A4.first + n][(r - 1) * 6 + c - 1] === "1";
    return white ? [250, 250, 250] : [15, 15, 15];
  }
  return PINK;
}

type On = (x: number, y: number) => number[] | null; // the part's colour there, or none
function photo(cam: Camera, part: On): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const sum = [0, 0, 0];
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const [u, v] = ground(cam, x + dx, y + dy);
        const c = part(u, -v) ?? sheet(u, -v);
        for (let i = 0; i < 3; i++) sum[i] += c[i] / 4;
      }
      out.set([...sum, 255], (y * W + x) * 4);
    }
  return out;
}
const GREY = [150, 152, 155];
const plate = (w: number, h: number, cx: number, cy: number, turn: number, holes: [number, number, number][] = []): On => (x, y) => {
  const [dx, dy] = [x - cx, y - cy];
  const [u, v] = [dx * Math.cos(turn) + dy * Math.sin(turn), -dx * Math.sin(turn) + dy * Math.cos(turn)];
  if (Math.abs(u) > w / 2 || Math.abs(v) > h / 2 || holes.some(([a, b, r]) => Math.hypot(u - a, v - b) < r)) return null;
  return GREY;
};
const read = (cam: Camera, part: On) => {
  const rgba = photo(cam, part);
  const seen = locate(findTags(greyOf(rgba, W, H)), W, H);
  return { rgba, seen, cut: seen && cutOut(rgba, W, H, seen.mat, seen.camera) };
};

// A box with straight holes left out: what a plate's mesh comes to for the outline.
function boxMesh(w: number, h: number, d: number): { positions: number[]; indices: number[] } {
  const p = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [(i & 1 ? w : 0) / 1000, (i & 2 ? h : 0) / 1000, (i & 4 ? d : 0) / 1000]);
  return { positions: p, indices: [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5] };
}

describe("the mat in a photo", () => {
  const cam = camera(0.35, 0.3, 430);
  const { seen, cut } = read(cam, plate(80, 40, 148, 92, 0.5));
  it("is found, says which it is, and gives the camera's place", () => {
    expect(seen?.mat.id).toBe("A4");
    for (let i = 0; i < 3; i++) expect(Math.abs(seen!.camera.eye[i] - cam.eye[i])).toBeLessThan(6);
  });
  it("measures a flat part to half a millimetre, at a slant", () => {
    const { a, b } = footprint(cut as Cut, seen!.camera);
    expect(Math.abs(a - 40)).toBeLessThan(0.5);
    expect(Math.abs(b - 80)).toBeLessThan(0.5);
  });
  it("a long bar across most of the sheet is only itself, no bits of the markers beside it", () => {
    const { seen: s, cut: c } = read(cam, plate(240, 28, 150, 92, 0.45));
    const { a, b } = footprint(c as Cut, s!.camera);
    expect(Math.abs(a - 28)).toBeLessThan(1);
    expect(Math.abs(b - 240)).toBeLessThan(1.5);
  });
  it("tells the plate of that size from one 4 mm longer", () => {
    const shapes = new Map([["aaaaaaaaaaaaaaaa", readShape([boxMesh(80, 40, 0.5)])!], ["bbbbbbbbbbbbbbbb", readShape([boxMesh(84, 40, 0.5)])!], ["cccccccccccccccc", readShape([boxMesh(40, 200, 0.5)])!]]);
    const index: Indexed[] = [...shapes].map(([shape, s]) => ({ shape, poses: s.poses, skin: unpackSkin(packSkin(s.skin)) }));
    const could = couldBe(index, footprint(cut as Cut, seen!.camera), seen!.camera);
    expect(could.map((c) => c.shape)).not.toContain("cccccccccccccccc");
    const meshes = new Map<string, LightMesh>([...shapes].map(([shape, s]) => [shape, unpackMesh(packMesh(s.mesh))!]));
    const best = fitShapes(cut as Cut, seen!.camera, could, meshes, new Map(index.map((i) => [i.shape, i.poses]))).sort((x, y) => y.score - x.score);
    expect(best[0].shape).toBe("aaaaaaaaaaaaaaaa");
    expect(best[0].score).toBeGreaterThan(0.95);
  });
});

describe("what isn't a part on the mat", () => {
  const cam = camera(0.2, 0, 430);
  it("an empty mat says so", () => {
    const { seen, cut } = read(cam, () => null);
    expect(seen).not.toBeNull();
    expect(cut).toEqual({ why: "empty" });
  });
  it("no mat: nothing, whatever lies there", () => {
    const grey = new Uint8ClampedArray(W * H * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 251));
    expect(locate(findTags(greyOf(grey, W, H)), W, H)).toBeNull();
  });
});

describe("our items' sizes", () => {
  it("reads inches, fractions and millimetres", () => {
    expect(mm('1.125"')).toBeCloseTo(28.575);
    expect(mm('1 1/8"')).toBeCloseTo(28.575);
    expect(mm("13.75mm")).toBeCloseTo(13.75);
    expect(sizeOf("bearings", { od: '1.125"', flanged: "Radial" })).toMatchObject({ form: "disc" });
    expect(boreOf('1/2" Hex')).toBeCloseTo(12.7 * 1.1027); // as wide as it is all round
  });
  it("a bearing on the mat is the bearing of that size", () => {
    const { seen, cut } = read(camera(0.3, 0.1, 430), (x, y) => (Math.hypot(x - 150, y - 90) < 28.575 / 2 && Math.hypot(x - 150, y - 90) > 12.7 / 2 ? GREY : null));
    const m = measure(cut as Cut, seen!.camera);
    const flat = (od: string) => misfit(m, { form: "disc", od: [mm(od)!], h: 0 }, seen!.camera);
    expect(m.hole).not.toBeNull();
    expect(flat('1.125"')).toBeLessThan(flat('0.875"'));
    expect(flat('0.875"')).toBeGreaterThan(3);
  });
});

describe("which robot part it is", () => {
  const part = (id: string, shape: string, robotId = "r1", itemId: string | null = null): ScanPart => ({ id, shape, robotId, itemId });
  it("one clearly better stands out; two of a shape are both listed, this page's robot first", () => {
    const parts = [part("p1", "a", "r2"), part("p2", "a", "r1"), part("p3", "b")];
    const v = judge([{ shape: "a", score: 0.95 }, { shape: "b", score: 0.9 }], parts, { first: "r1" });
    expect(v.clear).toBe(true);
    expect(v.best.slice(0, 2).map((h) => h.partIds[0])).toEqual(["p2", "p1"]);
    expect(judge([{ shape: "a", score: 0.95 }, { shape: "b", score: 0.945 }], parts).clear).toBe(false);
  });
  it("a bought part used in two places is one answer", () => {
    const v = judge([{ shape: "a", score: 0.9 }], [part("p1", "a", "r1", "i1"), part("p2", "a", "r2", "i1")]);
    expect(v.best).toHaveLength(1);
    expect(v.best[0].partIds).toEqual(["p1", "p2"]);
  });
  it("nothing of that shape: nothing", () => expect(judge([{ shape: "a", score: 0.2 }], [part("p1", "a")]).best).toEqual([]));
});

describe("how often Scan is right", () => {
  it("counts the picked one's place among its own kind", () => {
    const offered = [{ item: "i1" }, { item: "i2" }, { part: "p1" }, { part: "p2" }];
    expect([placeOf(offered, { item: "i2" }), placeOf(offered, { part: "p1" }), placeOf(offered, { item: "i9" })]).toEqual([2, 1, 0]);
    const sums = sumUp([{ way: "mat", offered, picked: { part: "p1" } }, { way: "mat", offered, picked: { none: true } }, { way: "mat", offered, picked: null }]);
    expect(sums).toEqual([{ way: "mat", scans: 3, picked: 1, first: 1, three: 1, none: 1 }]);
  });
});
