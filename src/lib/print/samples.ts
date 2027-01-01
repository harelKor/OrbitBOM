// Made-up shapes, mm: the tests' and the sandbox's (/dev/print-plates).
import type { Tris } from "./stl";

export function block(w: number, d: number, h: number, x = 0, y = 0, z = 0): Tris {
  const positions = new Float32Array([0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [x + (i & 1 ? w : 0), y + (i & 2 ? d : 0), z + (i & 4 ? h : 0)]));
  return { positions, indices: new Uint32Array([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) };
}

// A round part with a hole through it, standing on z = 0.
export function ring(r: number, hole: number, h: number, n = 48): Tris {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const [c, s] = [Math.cos((i / n) * 2 * Math.PI), Math.sin((i / n) * 2 * Math.PI)];
    pos.push(r * c, r * s, 0, r * c, r * s, h, hole * c, hole * s, 0, hole * c, hole * s, h);
    const [a, b] = [i * 4, ((i + 1) % n) * 4];
    idx.push(a, b, b + 1, a, b + 1, a + 1); // outside
    idx.push(a + 2, b + 3, b + 2, a + 2, a + 3, b + 3); // the hole
    idx.push(a, b + 2, b, a, a + 2, b + 2); // bottom
    idx.push(a + 1, b + 1, b + 3, a + 1, b + 3, a + 3); // top
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

export function join(...all: Tris[]): Tris {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const t of all) {
    const from = pos.length / 3;
    pos.push(...t.positions);
    idx.push(...[...t.indices].map((i) => i + from));
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

// An HTD-5M pulley, its axis up: a flange, the teeth, a flange, and a bore right through.
export function pulley({ teeth = 24, belt = 9, bore = 22.2, flange = 1.5, over = 2.5 } = {}): Tris {
  const tip = (teeth * 5) / (2 * Math.PI) - 0.57;
  const n = teeth * 16;
  // Round grooves 2.06 deep, 3 wide, as near as 16 corners a tooth shows.
  const groove = (i: number) => {
    const x = (((i % 16) - 8) / 16) * 5;
    return Math.abs(x) >= 1.53 ? tip : tip - Math.min(2.06, Math.sqrt(1.53 ** 2 - x ** 2) * 1.35);
  };
  const rim = () => tip + over;
  const levels: [number, (i: number) => number][] = [[0, rim], [flange, rim], [flange, groove], [flange + belt, groove], [flange + belt, rim], [2 * flange + belt, rim]];
  const pos: number[] = [];
  const idx: number[] = [];
  const put = (z: number, r: (i: number) => number) => {
    for (let i = 0; i < n; i++) pos.push(r(i) * Math.cos((i / n) * 2 * Math.PI), r(i) * Math.sin((i / n) * 2 * Math.PI), z);
  };
  for (const [z, r] of levels) put(z, r);
  const last = levels.length - 1;
  put(levels[last][0], () => bore / 2);
  put(0, () => bore / 2);
  const rows = levels.length + 2;
  for (let k = 0; k < rows; k++) {
    const next = (k + 1) % rows;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx.push(k * n + i, k * n + j, next * n + j, k * n + i, next * n + j, next * n + i);
    }
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
