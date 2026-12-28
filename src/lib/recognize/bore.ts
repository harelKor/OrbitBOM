// Which bore a counted gear, sprocket or pulley has. Its teeth say how big it is (44 teeth at 20 to the inch
// is 2.3" across), so the round they lie on is a ruler: each bore it could have is laid over the picture at its
// true size, turned every way, and the one whose outline falls on real edges fits best. It sorts items that
// have the same tooth count (Harel, 2026-12-28: "find the exact parts"); it never rules one out. Pure.
import type { InvCategory } from "@/lib/inventory/categories";
import { factsOf, inches, type MatchItem } from "./match";
import type { Ring } from "./tips";

const IN = 25.4;
// Across the tips, inches: gears by diametral pitch, #25 / #35 chain by its pitch, belt pulleys by the belt's.
export function acrossTips(category: string, teeth: number, specs: Record<string, string>): number | null {
  if (category === "gears") return (teeth + 2) / (Number(/\d+/.exec(specs.dp ?? "")?.[0]) || 20);
  if (category === "sprockets") {
    const p = /35/.test(specs.chain ?? specs.pitch ?? "") ? 0.375 : 0.25;
    return p * (0.6 + 1 / Math.tan(Math.PI / teeth));
  }
  if (category === "pulleys") {
    const small = /3\s*mm/i.test(specs.pitch ?? "");
    return ((teeth * (small ? 3 : 5)) / Math.PI - (small ? 0.76 : 1.14)) / IN;
  }
  return null;
}

type Shape = { hex: boolean; half: number }; // half its width (across flats), inches
export function boreShape(bore: string): Shape | null {
  if (/spline|falcon|kraken|cim|rs\d|shifter|pattern/i.test(bore)) return null;
  const size = inches(bore);
  if (!size || size > 3) return null;
  return { hex: /hex/i.test(bore), half: size / 2 };
}

// Our items with this tooth count, each with how well its own bore fits what's seen, for the matcher to sort by
// (Reading.like). A bore that can't be laid over (a spline) stands between the ones that fit and the ones that don't.
export const UNSEEN = 0.55;
export const BORE_COUNTS = 2; // beside how alike the pictures are, which is far less to go by
export function boreLikes(seen: { rgba: ArrayLike<number>; size: number; ring: Ring }, teeth: number, items: MatchItem[], cats: InvCategory[]): Record<string, number> {
  const groups = new Map<number, { id: string; bore: string }[]>();
  const out: Record<string, number> = {};
  for (const i of items) {
    if (!["gears", "sprockets", "pulleys"].includes(i.category)) continue;
    const facts = factsOf(i, cats.find((c) => c.id === i.category));
    if (Number(facts.teeth) !== teeth) continue;
    out[i.id] = UNSEEN;
    const across = acrossTips(i.category, teeth, facts);
    if (!across || !facts.bore) continue;
    const key = Math.round(across * 1000);
    groups.set(key, [...(groups.get(key) ?? []), { id: i.id, bore: facts.bore }]);
  }
  for (const [across, list] of groups) {
    const fits = boreFits(seen.rgba, seen.size, seen.ring, across / 1000, [...new Set(list.map((i) => i.bore))]);
    for (const i of list) out[i.id] = fits?.[i.bore] ?? UNSEEN;
  }
  return out;
}

const N = 144;
const REACH = 0.8; // the flat picture goes this far out, 1 = the tips
const HALF = N / 2;

// The bores in `bores`, each with how well it fits, 0..1. Null: nothing to tell by.
// `ring`: the circle through the tips, in the picture's own pixels; `across`: how wide it is, inches.
export function boreFits(rgba: ArrayLike<number>, size: number, ring: Ring, across: number, bores: string[]): Record<string, number> | null {
  const shapes = bores.flatMap((name) => {
    const s = boreShape(name);
    const half = s && (s.half / (across / 2)) * (HALF / REACH);
    return s && half && half > 6 && half < HALF * 0.9 ? [{ name, hex: s.hex, half }] : [];
  });
  if (!shapes.length) return null;
  const { gx, gy, strong } = flatten(rgba, size, ring);
  if (!strong) return null;
  const at = (x: number, y: number, nx: number, ny: number) => {
    const i = Math.round(y) * N + Math.round(x);
    return i < 0 || i >= N * N ? 0 : Math.min(1, Math.abs(gx[i] * nx + gy[i] * ny) / strong);
  };
  const outline = (hex: boolean, half: number, turn: number, cx: number, cy: number) => {
    let sum = 0;
    let worst = 1;
    for (let side = 0; side < 6; side++) {
      let s = 0;
      for (let k = 0; k < 9; k++) {
        const along = (k - 4) / 4.6; // corners are rounded
        const a = turn + (side * Math.PI) / 3 + (hex ? 0 : (along * Math.PI) / 6);
        const t = hex ? along * half * Math.tan(Math.PI / 6) : 0;
        const nx = Math.cos(a);
        const ny = Math.sin(a);
        s += at(HALF + cx + nx * half - ny * t, HALF + cy + ny * half + nx * t, nx, ny);
      }
      sum += s / 9;
      worst = Math.min(worst, s / 9);
    }
    return (sum + worst) / 7;
  };
  const out: Record<string, number> = {};
  for (const s of shapes) {
    let best = { v: -1, half: 0, turn: 0, cx: 0, cy: 0 };
    const turns = s.hex ? 15 : 1;
    const take = (half: number, turn: number, cx: number, cy: number) => {
      const v = outline(s.hex, half, turn, cx, cy);
      if (v > best.v) best = { v, half, turn, cx, cy };
    };
    for (const k of [0.95, 1, 1.05]) for (let t = 0; t < turns; t++) for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) take(s.half * k, (t / turns) * (Math.PI / 3), x * 2, y * 2);
    for (let step = 1; step > 0.2; step /= 2) {
      const b = best;
      for (const d of [-1, 1]) {
        take(Math.max(s.half * 0.93, Math.min(s.half * 1.07, b.half + d * step)), b.turn, b.cx, b.cy);
        take(b.half, b.turn + d * step * 0.03, b.cx, b.cy);
        take(b.half, b.turn, b.cx + d * step, b.cy);
        take(b.half, b.turn, b.cx, b.cy + d * step);
      }
    }
    out[s.name] = best.v;
  }
  return out;
}

// The face as seen straight on, as how its tone changes at each place.
function flatten(rgba: ArrayLike<number>, size: number, r: Ring) {
  const c = Math.cos(r.turn);
  const s = Math.sin(r.turn);
  const flat = [0, 1, 2].map(() => new Float32Array(N * N));
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const u = ((i - HALF) / HALF) * REACH;
      const v = ((j - HALF) / HALF) * REACH;
      // Along the long axis and across it, so a round stays round.
      const p = u * c + v * s;
      const q = -u * s + v * c;
      const x = r.x + p * r.a * c - q * r.b * s;
      const y = r.y + p * r.a * s + q * r.b * c;
      const x0 = Math.max(0, Math.min(size - 2, Math.floor(x)));
      const y0 = Math.max(0, Math.min(size - 2, Math.floor(y)));
      const fx = Math.max(0, Math.min(1, x - x0));
      const fy = Math.max(0, Math.min(1, y - y0));
      const o = (y0 * size + x0) * 4;
      for (let k = 0; k < 3; k++)
        flat[k][j * N + i] = (rgba[o + k] * (1 - fx) + rgba[o + 4 + k] * fx) * (1 - fy) + (rgba[o + size * 4 + k] * (1 - fx) + rgba[o + size * 4 + 4 + k] * fx) * fy;
    }
  const gx = new Float32Array(N * N);
  const gy = new Float32Array(N * N);
  const sizes: number[] = [];
  for (let j = 2; j < N - 2; j++)
    for (let i = 2; i < N - 2; i++) {
      const o = j * N + i;
      let best = 0;
      for (const f of flat) {
        const x = f[o + 2] - f[o - 2] + 2 * (f[o + 1] - f[o - 1]) + (f[o + 1 - N] - f[o - 1 - N] + f[o + 1 + N] - f[o - 1 + N]);
        const y = f[o + 2 * N] - f[o - 2 * N] + 2 * (f[o + N] - f[o - N]) + (f[o + N - 1] - f[o - N - 1] + f[o + N + 1] - f[o - N + 1]);
        const m = x * x + y * y;
        if (m > best) {
          best = m;
          gx[o] = x;
          gy[o] = y;
        }
      }
      sizes.push(Math.sqrt(best));
    }
  sizes.sort((a, b) => a - b);
  // On a smooth face the bore's own edge is all there is, a hundredth of the picture.
  const strong = Math.max(sizes[Math.floor(sizes.length * 0.9)], sizes[Math.floor(sizes.length * 0.99)] * 0.4);
  return { gx, gy, strong: strong > 12 ? strong : 0 };
}
