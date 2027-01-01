// Binary STL in and out, for the print plates. Millimetres. Pure.

export type Tris = { positions: Float32Array; indices: Uint32Array };

// Corners in the same place become one: a 3MF mesh must be joined up, and it's a fifth of the size.
export function readStl(buf: ArrayBuffer): Tris {
  const view = new DataView(buf);
  const n = buf.byteLength >= 84 ? view.getUint32(80, true) : 0;
  if (!n || buf.byteLength < 84 + n * 50) throw new Error("Not a binary STL.");
  const seen = new Map<string, number>();
  const pos: number[] = [];
  const idx: number[] = [];
  for (let t = 0; t < n; t++) {
    const tri = [0, 1, 2].map((k) => {
      const at = 84 + t * 50 + 12 + k * 12;
      const p = [view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true)];
      const key = p.map((x) => Math.round(x * 1e4)).join();
      let i = seen.get(key);
      if (i === undefined) {
        seen.set(key, (i = pos.length / 3));
        pos.push(...p);
      }
      return i;
    });
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[2] !== tri[0]) idx.push(...tri);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

// `m`: row-major 4×4, mm.
export const at = (m: readonly number[], x: number, y: number, z: number): [number, number, number] => [
  m[0] * x + m[1] * y + m[2] * z + m[3],
  m[4] * x + m[5] * y + m[6] * z + m[7],
  m[8] * x + m[9] * y + m[10] * z + m[11],
];

// Every copy where it lies, as one file: how a whole plate goes into Eiger.
export function writeStl(copies: { mesh: Tris; m: readonly number[] }[]): Uint8Array {
  const n = copies.reduce((s, c) => s + c.mesh.indices.length / 3, 0);
  const out = new Uint8Array(84 + n * 50);
  const view = new DataView(out.buffer);
  view.setUint32(80, n, true);
  let o = 84;
  for (const { mesh, m } of copies) {
    const { positions: P, indices: I } = mesh;
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => at(m, P[I[t + k] * 3], P[I[t + k] * 3 + 1], P[I[t + k] * 3 + 2]));
      const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const nn = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const l = Math.hypot(...nn) || 1;
      [nn.map((x) => x / l), a, b, c].flat().forEach((x, i) => view.setFloat32(o + i * 4, x, true));
      o += 50;
    }
  }
  return out;
}
