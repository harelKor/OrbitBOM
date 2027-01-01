// Reads what the slicer made: time and grams a plate, how much of each kind of line, and a picture of one
// layer, so a plan is checked by what would really be printed.
import { readFileSync, writeFileSync } from "node:fs";
import { png } from "../cad/draw";

export type Move = { kind: string; x0: number; y0: number; x1: number; y1: number; e: number; w: number };
export type Layer = { z: number; h: number; moves: Move[] };
export type Sliced = { file: string; time: string; seconds: number; grams: number; layers: Layer[]; cm3: Record<string, number> };

const AREA = Math.PI * 0.875 ** 2; // 1.75 mm filament
const secondsOf = (t: string) => [...t.matchAll(/(\d+)([dhms])/g)].reduce((s, m) => s + Number(m[1]) * { d: 86400, h: 3600, m: 60, s: 1 }[m[2] as "d"], 0);

export function readGcode(file: string): Sliced {
  const text = readFileSync(file, "utf8");
  const head = (re: RegExp) => re.exec(text)?.[1]?.trim() ?? "";
  const time = head(/total estimated time: (.+)/);
  const grams = head(/; total filament weight \[g\] : (.+)/).split(",").reduce((s, x) => s + Number(x), 0);
  const layers: Layer[] = [];
  const cm3: Record<string, number> = {};
  let [x, y, e, kind, w, relative] = [0, 0, 0, "", 0.42, true];
  const body = text.slice(Math.max(0, text.indexOf("; CHANGE_LAYER")), text.lastIndexOf("; EXECUTABLE_BLOCK_END") + 1 || undefined);
  for (const line of body.split("\n")) {
    if (line.startsWith("; ")) {
      if (line.startsWith("; Z_HEIGHT: ")) layers.push({ z: Number(line.slice(12)), h: 0.2, moves: [] });
      else if (line.startsWith("; LAYER_HEIGHT: ") && layers.length) layers[layers.length - 1].h = Number(line.slice(16));
      else if (line.startsWith("; FEATURE: ")) kind = line.slice(11).trim();
      else if (line.startsWith("; LINE_WIDTH: ")) w = Number(line.slice(14));
      continue;
    }
    if (line.startsWith("M83")) relative = true;
    else if (line.startsWith("M82")) relative = false;
    else if (line.startsWith("G92 E")) e = Number(line.slice(5));
    if (!/^G[0123] /.test(line)) continue;
    const v: Record<string, number> = {};
    for (const m of line.split(";")[0].matchAll(/([XYEIJ])(-?[\d.]+)/g)) v[m[1]] = Number(m[2]);
    const [nx, ny] = [v.X ?? x, v.Y ?? y];
    const by = v.E === undefined ? 0 : relative ? v.E : v.E - e;
    if (v.E !== undefined) e = v.E;
    if (by > 0 && (nx !== x || ny !== y) && layers.length && kind !== "Custom") {
      cm3[kind] = (cm3[kind] ?? 0) + (by * AREA) / 1000;
      const moves = layers[layers.length - 1].moves;
      if (v.I === undefined && v.J === undefined) moves.push({ kind, x0: x, y0: y, x1: nx, y1: ny, e: by, w });
      else {
        // An arc, in short lines.
        const [cx, cy] = [x + (v.I ?? 0), y + (v.J ?? 0)];
        const r = Math.hypot(x - cx, y - cy);
        const a0 = Math.atan2(y - cy, x - cx);
        let turn = Math.atan2(ny - cy, nx - cx) - a0;
        if (line.startsWith("G3") && turn <= 0) turn += 2 * Math.PI;
        if (line.startsWith("G2") && turn >= 0) turn -= 2 * Math.PI;
        const n = Math.max(1, Math.ceil(Math.abs(turn) / 0.15));
        let [px, py] = [x, y];
        for (let i = 1; i <= n; i++) {
          const [qx, qy] = [cx + r * Math.cos(a0 + (turn * i) / n), cy + r * Math.sin(a0 + (turn * i) / n)];
          moves.push({ kind, x0: px, y0: py, x1: qx, y1: qy, e: by / n, w });
          [px, py] = [qx, qy];
        }
      }
    }
    [x, y] = [nx, ny];
  }
  return { file, time, seconds: secondsOf(time), grams, layers, cm3 };
}

// The layer of the part nearest a height: supports may have layers of their own between them.
export const layerAt = (s: Sliced, z: number): Layer =>
  s.layers.filter((l) => l.moves.some((m) => /wall/i.test(m.kind))).reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a));

// Bambu Studio's own colours, near enough.
const COLOUR: [RegExp, number][] = [
  [/outer wall/i, 0xf97316],
  [/overhang/i, 0x1d4ed8],
  [/inner wall/i, 0xeab308],
  [/sparse/i, 0xb91c1c],
  [/internal solid|solid/i, 0x9333ea],
  [/top|bottom/i, 0xdb2777],
  [/bridge/i, 0x0ea5e9],
  [/support/i, 0x22c55e],
];
export const colourName = "orange = outer wall, yellow = inner walls, red = infill, purple = solid infill, pink = top or bottom, blue = overhang or bridge, green = support, grey = gaps filled and brim";

// One layer from above, each line at its own width. `frame`: [x0, y0, x1, y1] mm, or all of it.
export function drawLayer(layer: Layer, file: string, frame?: number[], W = 1400) {
  const pts = layer.moves.flatMap((m) => [[m.x0, m.y0], [m.x1, m.y1]]);
  if (!pts.length) throw new Error("Nothing is printed in that layer.");
  const ends = (k: number) => pts.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
  const [[ax0, ax1], [ay0, ay1]] = [ends(0), ends(1)];
  const [x0, y0, x1, y1] = frame ?? [ax0 - 2, ay0 - 2, ax1 + 2, ay1 + 2];
  const scale = W / Math.max(x1 - x0, y1 - y0);
  const [w, h] = [Math.round((x1 - x0) * scale), Math.round((y1 - y0) * scale)];
  const img = new Uint8Array(w * h * 3).fill(255);
  for (const m of layer.moves) {
    const c = COLOUR.find(([re]) => re.test(m.kind))?.[1] ?? 0x9ca3af;
    const r = (m.w / 2) * scale * 0.85;
    const [ax, ay, bx, by] = [(m.x0 - x0) * scale, (y1 - m.y0) * scale, (m.x1 - x0) * scale, (y1 - m.y1) * scale];
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    for (let y = Math.max(0, Math.floor(Math.min(ay, by) - r)); y <= Math.min(h - 1, Math.ceil(Math.max(ay, by) + r)); y++)
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx) - r)); x <= Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r)); x++) {
        const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2));
        if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) > r) continue;
        img.set([(c >> 16) & 255, (c >> 8) & 255, c & 255], (y * w + x) * 3);
      }
  }
  writeFileSync(file, png(img, w, h));
}
