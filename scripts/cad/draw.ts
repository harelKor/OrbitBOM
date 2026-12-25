// Draws a system to a PNG, so Claude can look at it: straight-on views without perspective, a small
// z-buffer of its own (no browser, no graphics card), the picked parts coloured and numbered, the
// rest grey, and a picked part hidden behind others showing through.
import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import * as THREE from "three";
import type { Copy } from "./system";

// The way you look, and what's up in the picture (Onshape's axes: Z up, looking along +Y is Front).
export const VIEWS: Record<string, [THREE.Vector3Tuple, THREE.Vector3Tuple]> = {
  front: [[0, 1, 0], [0, 0, 1]],
  back: [[0, -1, 0], [0, 0, 1]],
  right: [[-1, 0, 0], [0, 0, 1]],
  left: [[1, 0, 0], [0, 0, 1]],
  top: [[0, 0, -1], [0, 1, 0]],
  bottom: [[0, 0, 1], [0, 1, 0]],
  iso: [[-1, 1, -0.8], [0, 0, 1]],
  iso2: [[1, 1, -0.8], [0, 0, 1]],
  iso3: [[-1, -1, -0.8], [0, 0, 1]],
  iso4: [[1, -1, 0.8], [0, 0, 1]],
};
export const VIEW_NAMES = Object.keys(VIEWS);

const COLOURS = [0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x00a5b5, 0xd0a000, 0xf032e6, 0x7a9900, 0x9a6324, 0x800000, 0x008066, 0x000075, 0xff7f7f, 0x5f9ea0];
export const colourOf = (i: number) => COLOURS[i % COLOURS.length];
export const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

// 3x5 dots a digit, a row per number (bits 4 2 1).
const FONT = [[7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1], [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 2, 2, 2], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7]];

export type Layer = { z: Float32Array; id: Int32Array; shade: Uint8Array };
export const layer = (n: number): Layer => ({ z: new Float32Array(n).fill(Infinity), id: new Int32Array(n).fill(-1), shade: new Uint8Array(n) });

// A copy's corners in picture axes: right, up, away.
export function flatten(g: THREE.BufferGeometry, m: THREE.Matrix4, right: THREE.Vector3, up: THREE.Vector3, look: THREE.Vector3): Float32Array {
  const pos = g.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(m);
    out.set([p.dot(right), p.dot(up), p.dot(look)], i * 3);
  }
  return out;
}

// One copy's triangles into the layers, as number k. `cut`: what is sawn off, by picture axes.
export function fill(q: Float32Array, idx: ArrayLike<number>, k: number, layers: Layer[], { W, H, scale, ox, oy, cut }: { W: number; H: number; scale: number; ox: number; oy: number; cut?: (r: number, u: number, z: number) => boolean }) {
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, d] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3];
    const ax = q[a] * scale + ox, ay = oy - q[a + 1] * scale;
    const bx = q[b] * scale + ox, by = oy - q[b + 1] * scale;
    const cx = q[d] * scale + ox, cy = oy - q[d + 1] * scale;
    const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const lx = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)), hx = Math.min(W - 1, Math.floor(Math.max(ax, bx, cx) - 0.5));
    const ly = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)), hy = Math.min(H - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    if (lx > hx || ly > hy) continue;
    const e1 = [q[b] - q[a], q[b + 1] - q[a + 1], q[b + 2] - q[a + 2]];
    const e2 = [q[d] - q[a], q[d + 1] - q[a + 1], q[d + 2] - q[a + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const len = Math.hypot(n[0], n[1], n[2]) || 1;
    const side = n[2] > 0 ? -1 : 1; // towards the eye
    const light = (side * (-0.35 * n[0] + 0.55 * n[1] - 0.75 * n[2])) / len;
    const shade = Math.round(255 * Math.min(1, 0.55 + 0.45 * Math.max(0, light)));
    for (let y = ly; y <= hy; y++) {
      for (let x = lx; x <= hx; x++) {
        const px = x + 0.5, py = y + 0.5;
        const wb = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area;
        const wc = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area;
        if (wb < 0 || wc < 0 || wb + wc > 1) continue;
        const z = q[a + 2] + wb * e1[2] + wc * e2[2];
        if (cut?.((px - ox) / scale, (oy - py) / scale, z)) continue;
        const i = y * W + x;
        for (const l of layers) {
          if (z >= l.z[i]) continue;
          l.z[i] = z;
          l.id[i] = k;
          l.shade[i] = shade;
        }
      }
    }
  }
}

// A number in black on white, in dots of Z pixels, with its top left at x, y.
export function number(img: Uint8Array, w: number, h: number, value: number, x0: number, y0: number, Z = 3) {
  const text = String(value);
  const tw = text.length * 4 * Z + Z;
  const lx = Math.min(w - tw, Math.max(0, Math.round(x0)));
  const ly = Math.min(h - 7 * Z, Math.max(0, Math.round(y0)));
  const put = (x: number, y: number, c: number) => img.fill(c, (y * w + x) * 3, (y * w + x) * 3 + 3);
  for (let y = 0; y < 7 * Z; y++) for (let x = 0; x < tw; x++) put(lx + x, ly + y, 255);
  [...text].forEach((ch, d) => {
    FONT[Number(ch)].forEach((row, r) => {
      for (let b = 0; b < 3; b++) if (row & (4 >> b)) for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) put(lx + Z + (d * 4 + b) * Z + x, ly + (r + 1) * Z + y, 0);
    });
  });
}

type Opts = { view: string; colour: Map<number, number>; only?: boolean; frame?: Set<number>; w?: number; h?: number; labels?: boolean };

export function draw(list: Copy[], file: string, { view, colour, only, frame, w = 1400, h = 1000, labels = true }: Opts) {
  const v = VIEWS[view];
  if (!v) throw new Error(`No view "${view}". Views: ${VIEW_NAMES.join(", ")}.`);
  const S = 2; // drawn at twice the size, then averaged: smooth edges
  const W = w * S;
  const H = h * S;
  const look = new THREE.Vector3(...v[0]).normalize();
  const right = look.clone().cross(new THREE.Vector3(...v[1])).normalize();
  const up = right.clone().cross(look);
  const shown = list.filter((c) => !only || colour.has(c.n));
  if (!shown.length) throw new Error("None of those parts are in the 3D model.");

  // Every shown copy's corners in picture axes: right, up, away.
  const flat = shown.map((c) => flatten(c.geometry, c.matrix, right, up, look));
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  shown.forEach((c, k) => {
    if (frame && !frame.has(c.n)) return;
    for (let i = 0; i < flat[k].length; i += 3) {
      x0 = Math.min(x0, flat[k][i]);
      x1 = Math.max(x1, flat[k][i]);
      y0 = Math.min(y0, flat[k][i + 1]);
      y1 = Math.max(y1, flat[k][i + 1]);
    }
  });
  const scale = Math.min((W * 0.92) / Math.max(x1 - x0, 1e-6), (H * 0.92) / Math.max(y1 - y0, 1e-6));
  const ox = W / 2 - ((x0 + x1) / 2) * scale;
  const oy = H / 2 + ((y0 + y1) / 2) * scale;

  // Two layers: everything, and the picked parts alone (to show through what's in front).
  const all = layer(W * H);
  const top = layer(W * H);
  shown.forEach((c, k) => fill(flat[k], c.geometry.index!.array, k, colour.has(c.n) ? [all, top] : [all], { W, H, scale, ox, oy }));

  const big = new Uint8Array(W * H * 3).fill(255);
  const GREY = 0xc4c8ce;
  const at = (l: Layer, i: number, x: number): [number, number, number] => {
    const k = l.id[i];
    const c = colour.get(shown[k].n) ?? GREY;
    // A line where the part, or how it faces, changes.
    const edge = [x + 1 < W ? i + 1 : i, i + W < W * H ? i + W : i].some((j) => l.id[j] !== k || Math.abs(l.z[j] - l.z[i]) > 6e-3 || Math.abs(l.shade[j] - l.shade[i]) > 28);
    const s = (l.shade[i] / 255) * (edge ? 0.35 : 1);
    return [((c >> 16) & 255) * s, ((c >> 8) & 255) * s, (c & 255) * s];
  };
  const spots = new Map<number, { x: number; y: number; n: number }>();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (all.id[i] < 0) continue;
      let rgb = at(all, i, x);
      if (top.id[i] >= 0) {
        if (top.id[i] !== all.id[i]) {
          const t = at(top, i, x);
          rgb = [0, 1, 2].map((j) => rgb[j] * 0.45 + t[j] * 0.55) as [number, number, number];
        }
        const s = spots.get(top.id[i]) ?? { x: 0, y: 0, n: 0 };
        s.x += x;
        s.y += y;
        s.n++;
        spots.set(top.id[i], s);
      }
      big.set(rgb, i * 3);
    }
  }

  const img = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let j = 0; j < 3; j++) {
        const i = (y * S * W + x * S) * 3 + j;
        img[(y * w + x) * 3 + j] = (big[i] + big[i + 3] + big[i + W * 3] + big[i + W * 3 + 3]) / 4;
      }
    }
  }
  // Each picked part's number, once, on its copy that shows most, at that copy's own pixel nearest its middle.
  if (labels) {
    const best = new Map<number, { k: number; n: number }>();
    for (const [k, s] of spots) if (s.n > (best.get(shown[k].n)?.n ?? 0)) best.set(shown[k].n, { k, n: s.n });
    const near = new Map([...best.values()].map(({ k }) => [k, { d: Infinity, x: 0, y: 0 }]));
    for (let i = 0; i < W * H; i++) {
      const b = near.get(top.id[i]);
      if (!b) continue;
      const s = spots.get(top.id[i])!;
      const [x, y] = [i % W, Math.floor(i / W)];
      const d = (x - s.x / s.n) ** 2 + (y - s.y / s.n) ** 2;
      if (d < b.d) Object.assign(b, { d, x, y });
    }
    const Z = 3; // dot size
    for (const [n, { k }] of best) number(img, w, h, n, near.get(k)!.x / S - (String(n).length * 4 * Z + Z) / 2, near.get(k)!.y / S - 3.5 * Z, Z);
  }
  writeFileSync(file, png(img, w, h));
}

export function png(rgb: Uint8Array, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
