// The robot's 3D model, step 2: a Part Studio's meshes in a small binary file, read by the
// browser viewer. One file per Part Studio revision, kept in R2 (gzipped).
//
// Layout (little-endian, 4-byte aligned): "OBM2", body count, then per body:
// id length, id bytes (padded to 4), appearance flag (1 when set), rgba bytes, vertex count,
// index count, float32 xyz, uint32 indices. "OBM1" files have no appearance fields.
// After the bodies, since 2027-01-02: "PNT1", run count, then per run of painted faces: body index,
// first vertex, vertex count, rgba bytes. Code that doesn't know it stops at the last body.

// Onshape's appearance of a part: colour 0-1 and opacity 0-1.
export type Appearance = { color: [number, number, number]; opacity: number };
// Faces painted another colour than their part: a run of its vertices (no two faces share one), colour 0-1.
// Not part of the picture's name (meshRev.ts), so a file that learns its paint later is the same part.
export type Paint = { from: number; count: number; color: [number, number, number] };
export type Mesh = { partId: string; positions: Float32Array; indices: Uint32Array; appearance?: Appearance; paint?: Paint[] };

const PAINT = 0x31544e50; // "PNT1"
const MAGIC_V1 = 0x314d424f; // "OBM1"
const MAGIC = 0x324d424f; // "OBM2"

type Vec = number[] | { x: number; y: number; z: number };
type Facet = { vertices?: Vec[]; indices?: number[] };
type Look = { color?: unknown; opacity?: unknown };
type Face = { facets?: Facet[]; appearance?: Look; color?: unknown };
type Body = { id?: string; facetPoints?: Vec[]; faces?: Face[]; appearance?: Look; color?: unknown };
export type Tessellation = Body[] | { bodies?: Body[]; facetPoints?: Vec[] };

const unit = (x: number) => Math.min(1, Math.max(0, x));

// A Base64 colour from tessellatedfaces: 3 or 4 bytes R, G, B(, A) (0-255), or 4 float64s (0-1).
function base64Rgba(s: string): [number, number, number, number] | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s) || s.length % 4) return undefined;
  const bytes = Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));
  if (bytes.byteLength === 3) return [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255, 1];
  if (bytes.byteLength === 4) return [bytes[0] / 255, bytes[1] / 255, bytes[2] / 255, bytes[3] / 255];
  if (bytes.byteLength >= 32) {
    const view = new DataView(bytes.buffer);
    const f = [0, 1, 2, 3].map((i) => view.getFloat64(i * 8, true));
    if (f.every((x) => Number.isFinite(x))) return f.map(unit) as [number, number, number, number];
  }
  return undefined;
}

// Onshape's colour, in whichever shape it comes: Base64 RGBA, [r, g, b(, a)], { red, green, blue }
// or { r, g, b(, a) }, "#rrggbb", or a packed 0xrrggbb number. Channels 0-255 or 0-1. The alpha,
// when the colour carries one, is returned 0-1.
function rgba(c: unknown): { color: [number, number, number]; alpha?: number } | undefined {
  if (typeof c === "string" && !/^#?[0-9a-f]{6}$/i.test(c)) {
    const v = base64Rgba(c);
    return v && { color: [v[0], v[1], v[2]], alpha: v[3] };
  }
  let v: unknown[] | undefined;
  if (Array.isArray(c)) v = c;
  else if (typeof c === "string") v = [0, 2, 4].map((i) => parseInt(c.replace("#", "").slice(i, i + 2), 16));
  else if (typeof c === "number" && Number.isFinite(c)) v = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  else if (c && typeof c === "object") {
    const o = c as Record<string, unknown>;
    v = [o.red ?? o.r, o.green ?? o.g, o.blue ?? o.b, o.alpha ?? o.a];
  }
  const n = v?.slice(0, 3).map(Number);
  if (!n || n.length < 3 || n.some((x) => !Number.isFinite(x))) return undefined;
  const scale = n.some((x) => x > 1) ? 255 : 1;
  const a = v!.length > 3 && v![3] != null ? Number(v![3]) : NaN;
  return {
    color: [unit(n[0] / scale), unit(n[1] / scale), unit(n[2] / scale)],
    ...(Number.isFinite(a) && { alpha: unit(a > 1 ? a / 255 : a) }),
  };
}

// An appearance { color, opacity }, or a bare colour. Opacity is 0-255 (older answers 0-1).
export function lookOf(look: unknown): Appearance | undefined {
  if (look == null) return undefined;
  const obj = typeof look === "object" && !Array.isArray(look) && "color" in look ? (look as Look) : { color: look };
  const c = rgba(obj.color);
  if (!c) return undefined;
  const o = obj.opacity == null ? NaN : Number(obj.opacity);
  const opacity = Number.isFinite(o) ? (o > 1 ? o / 255 : o) : (c.alpha ?? 1);
  return { color: c.color, opacity: unit(opacity) };
}

// The part's appearance, else its first face's, else the Part Studio's appearance for the part.
function appearanceOf(body: Body, fallback?: Appearance): Appearance | undefined {
  const looks = [body.appearance, body.color, ...(body.faces ?? []).flatMap((f) => [f.appearance, f.color])];
  for (const look of looks) {
    const a = lookOf(look);
    if (a) return a;
  }
  return fallback;
}

const byte = (x: number) => Math.round(x * 255);
const sameColor = (a: number[], b: number[]) => a.every((x, i) => byte(x) === byte(b[i]));

const xyz = (v: Vec): [number, number, number] => (Array.isArray(v) ? [v[0], v[1], v[2]] : [v.x, v.y, v.z]);

// Onshape's tessellatedfaces answer to meshes. Vertices are shared within a face only, so the
// viewer's smooth normals keep a part's edges crisp. `appearances` (part id → look, from the
// Part Studio's parts list) colours bodies the tessellation sent without a colour.
export function meshesFromTessellation(t: Tessellation, appearances?: Map<string, Appearance>): Mesh[] {
  const bodies = Array.isArray(t) ? t : (t.bodies ?? []);
  const shared = Array.isArray(t) ? undefined : t.facetPoints;
  const out: Mesh[] = [];
  for (const body of bodies) {
    if (!body.id) continue;
    const points = body.facetPoints ?? shared;
    const pos: number[] = [];
    const idx: number[] = [];
    const appearance = appearanceOf(body, appearances?.get(body.id));
    const paint: Paint[] = [];
    for (const face of body.faces ?? []) {
      const from = pos.length / 3;
      const seen = new Map<string, number>();
      for (const facet of face.facets ?? []) {
        const verts = facet.vertices?.length
          ? facet.vertices
          : points && facet.indices
            ? facet.indices.map((i) => points[i]).filter(Boolean)
            : [];
        if (verts.length < 3) continue;
        for (const v of verts.slice(0, 3)) {
          const p = xyz(v);
          const k = p.join(",");
          let i = seen.get(k);
          if (i === undefined) {
            i = pos.length / 3;
            seen.set(k, i);
            pos.push(...p);
          }
          idx.push(i);
        }
      }
      const look = lookOf(face.appearance) ?? lookOf(face.color);
      const count = pos.length / 3 - from;
      if (!look || !count || (appearance && sameColor(look.color, appearance.color))) continue;
      const last = paint.at(-1);
      if (last && last.from + last.count === from && sameColor(last.color, look.color)) last.count += count;
      else paint.push({ from, count, color: look.color });
    }
    if (idx.length) out.push({ partId: body.id, positions: new Float32Array(pos), indices: new Uint32Array(idx), appearance, ...(paint.length && { paint }) });
  }
  return out;
}

const pad4 = (n: number) => (n + 3) & ~3;

export function encodeMeshes(meshes: Mesh[]): Uint8Array {
  const enc = new TextEncoder();
  const ids = meshes.map((m) => enc.encode(m.partId));
  let size = 8;
  meshes.forEach((m, i) => (size += 4 + pad4(ids[i].length) + 8 + 8 + m.positions.byteLength + m.indices.byteLength));
  const runs = meshes.flatMap((m, i) => (m.paint ?? []).map((p) => ({ i, ...p })));
  size += 8 + runs.length * 16;
  const buf = new ArrayBuffer(size);
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, meshes.length, true);
  let o = 8;
  meshes.forEach((m, i) => {
    view.setUint32(o, ids[i].length, true);
    bytes.set(ids[i], o + 4);
    o += 4 + pad4(ids[i].length);
    const a = m.appearance;
    view.setUint32(o, a ? 1 : 0, true);
    if (a) [...a.color, a.opacity].forEach((v, j) => view.setUint8(o + 4 + j, Math.round(v * 255)));
    o += 8;
    view.setUint32(o, m.positions.length / 3, true);
    view.setUint32(o + 4, m.indices.length, true);
    o += 8;
    new Float32Array(buf, o, m.positions.length).set(m.positions);
    o += m.positions.byteLength;
    new Uint32Array(buf, o, m.indices.length).set(m.indices);
    o += m.indices.byteLength;
  });
  view.setUint32(o, PAINT, true);
  view.setUint32(o + 4, runs.length, true);
  o += 8;
  for (const r of runs) {
    [r.i, r.from, r.count].forEach((v, j) => view.setUint32(o + j * 4, v, true));
    [...r.color, 1].forEach((v, j) => view.setUint8(o + 12 + j, byte(v)));
    o += 16;
  }
  return bytes;
}

export function decodeMeshes(buf: ArrayBuffer): Mesh[] {
  const view = new DataView(buf);
  const magic = buf.byteLength < 8 ? 0 : view.getUint32(0, true);
  if (magic !== MAGIC && magic !== MAGIC_V1) throw new Error("Not a robot model file.");
  const dec = new TextDecoder();
  const count = view.getUint32(4, true);
  const out: Mesh[] = [];
  let o = 8;
  for (let i = 0; i < count; i++) {
    const len = view.getUint32(o, true);
    const partId = dec.decode(new Uint8Array(buf, o + 4, len));
    o += 4 + pad4(len);
    let appearance: Appearance | undefined;
    if (magic === MAGIC) {
      if (view.getUint32(o, true) === 1) {
        const [r, g, b, a] = [0, 1, 2, 3].map((j) => view.getUint8(o + 4 + j) / 255);
        appearance = { color: [r, g, b], opacity: a };
      }
      o += 8;
    }
    const nv = view.getUint32(o, true);
    const ni = view.getUint32(o + 4, true);
    o += 8;
    const positions = new Float32Array(buf, o, nv * 3);
    o += nv * 12;
    const indices = new Uint32Array(buf, o, ni);
    o += ni * 4;
    out.push({ partId, positions, indices, ...(appearance && { appearance }) });
  }
  if (o + 8 <= buf.byteLength && view.getUint32(o, true) === PAINT) {
    const runs = view.getUint32(o + 4, true);
    for (let r = 0, at = o + 8; r < runs; r++, at += 16) {
      const [body, from, n] = [0, 4, 8].map((j) => view.getUint32(at + j, true));
      const [red, green, blue] = [12, 13, 14].map((j) => view.getUint8(at + j) / 255);
      (out[body].paint ??= []).push({ from, count: n, color: [red, green, blue] });
    }
  }
  return out;
}

// The paint of `fresh` (the same Part Studio read again) put on the kept meshes, whose numbers stay as they are:
// only on parts that came out exactly the same. How many parts got some.
export function takePaint(kept: Mesh[], fresh: Mesh[]): number {
  const by = new Map(fresh.map((m) => [m.partId, m]));
  const same = (a: ArrayLike<number>, b: ArrayLike<number>) => a.length === b.length && Array.prototype.every.call(a, (x, i) => x === b[i]);
  let painted = 0;
  for (const m of kept) {
    const f = by.get(m.partId);
    if (!f?.paint || !same(m.positions, f.positions) || !same(m.indices, f.indices)) continue;
    m.paint = f.paint;
    painted++;
  }
  return painted;
}

// A part as one piece per colour, for what draws a shape in one colour (over Onshape's model): the faces in the
// part's own colour, then each painted colour's.
export function byPaint({ positions, indices, paint = [] }: Pick<Mesh, "positions" | "indices" | "paint">): { own: Uint32Array; painted: { color: Paint["color"]; positions: Float32Array; indices: Uint32Array }[] } {
  if (!paint.length) return { own: new Uint32Array(indices), painted: [] };
  const groups = new Map<string, { color: Paint["color"]; pos: number[]; idx: number[] }>();
  const at = new Int32Array(positions.length / 3).fill(-1);
  const of: ({ pos: number[]; idx: number[] } | undefined)[] = new Array(at.length);
  for (const p of paint) {
    const k = p.color.map(byte).join();
    const g = groups.get(k) ?? { color: p.color, pos: [], idx: [] };
    groups.set(k, g);
    for (let v = p.from; v < p.from + p.count; v++) {
      at[v] = g.pos.length / 3;
      of[v] = g;
      g.pos.push(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2]);
    }
  }
  const own: number[] = [];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const g = of[indices[t]];
    for (let j = 0; j < 3; j++) (g ? g.idx : own).push(g ? at[indices[t + j]] : indices[t + j]);
  }
  return { own: new Uint32Array(own), painted: [...groups.values()].map((g) => ({ color: g.color, positions: new Float32Array(g.pos), indices: new Uint32Array(g.idx) })) };
}
