// How a part is printed beyond the plates window's own choices: settings of its own, areas inside it with other
// settings (more infill behind a pulley's teeth, more walls around a screw hole), places that get no supports,
// and layer heights by height (Harel, 2027-01-01). Claude writes a plan as JSON (`planSchema`), and `cook` turns
// it into the shapes Bambu Studio knows: modifiers, support blockers and height ranges. Pure.
import { z } from "zod";
import { across, type Feature } from "./features";
import type { V3 } from "./side";
import type { Tris } from "./stl";

export type Settings = Record<string, string>;
export type Area = { name: string; type: "modifier_part" | "support_blocker" | "support_enforcer"; mesh: Tris; settings: Settings };
export type LayerRange = { from: number; to: number; settings: Settings }; // mm above the bed
export type Recipe = { settings: Settings; areas: Area[]; layers: LayerRange[] };

const between = (lo: number, hi: number, whole = false) => (v: string) => /^\d+(\.\d+)?$/.test(v) && Number(v) >= lo && Number(v) <= hi && (!whole || Number.isInteger(Number(v)));
const percent = (v: string) => /^\d+%$/.test(v) && parseInt(v) <= 100;
const one = (...of: string[]) => (v: string) => of.includes(v);
const yes = one("0", "1");
const INFILL = ["grid", "line", "cubic", "triangles", "tri-hexagon", "gyroid", "honeycomb", "adaptivecubic", "alignedrectilinear", "3dhoneycomb", "crosshatch", "zig-zag", "concentric", "supportcubic", "lightning"];
const TOP = ["concentric", "zig-zag", "monotonic", "monotonicline", "alignedrectilinear"];
// Bambu Studio's own names (PrintConfig.hpp 2.5): the ones worth changing, and what they may be. A name it
// doesn't know is dropped by it without a word, so only these get through.
// Inside an area or a height range: PrintRegionConfig.
const IN_AREAS: Record<string, (v: string) => boolean> = {
  sparse_infill_density: percent,
  sparse_infill_pattern: one(...INFILL),
  wall_loops: between(1, 20, true),
  top_shell_layers: between(0, 30, true),
  bottom_shell_layers: between(0, 30, true),
  top_surface_pattern: one(...TOP),
  bottom_surface_pattern: one(...TOP),
  infill_direction: between(0, 360),
  infill_combination: yes,
  infill_wall_overlap: percent,
  ironing_type: one("no ironing", "top", "topmost", "solid"),
  fuzzy_skin: one("none", "external", "all", "allwalls"),
  outer_wall_speed: between(10, 300),
  inner_wall_speed: between(10, 300),
  sparse_infill_speed: between(10, 300),
  internal_solid_infill_speed: between(10, 300),
  top_surface_speed: between(10, 300),
  outer_wall_line_width: between(0.3, 0.8),
  inner_wall_line_width: between(0.3, 0.8),
  sparse_infill_line_width: between(0.3, 0.8),
};
// A whole part's: those and PrintObjectConfig's.
const IN_PARTS: typeof IN_AREAS = {
  ...IN_AREAS,
  layer_height: between(0.08, 0.28),
  enable_support: yes,
  support_type: one("normal(auto)", "tree(auto)", "normal(manual)", "tree(manual)"),
  support_style: one("default", "grid", "snug", "tree_slim", "tree_strong", "tree_hybrid", "tree_organic"),
  support_threshold_angle: between(0, 89, true),
  support_on_build_plate_only: yes,
  support_critical_regions_only: yes,
  support_remove_small_overhang: yes,
  bridge_no_support: yes,
  support_top_z_distance: between(0, 0.6),
  support_bottom_z_distance: between(0, 0.6),
  support_interface_top_layers: between(0, 6, true),
  support_interface_bottom_layers: between(0, 6, true),
  support_interface_spacing: between(0, 2),
  support_object_xy_distance: between(0, 2),
  brim_type: one("auto_brim", "outer_only", "inner_only", "outer_and_inner", "no_brim"),
  brim_width: between(0, 20),
  brim_object_gap: between(0, 1),
  seam_position: one("nearest", "aligned", "back", "random"),
  wall_generator: one("classic", "arachne"),
  wall_sequence: one("inner wall/outer wall", "outer wall/inner wall", "inner-outer-inner wall"),
  elefant_foot_compensation: between(0, 1),
  xy_hole_compensation: (v) => between(0, 1)(v.replace(/^-/, "")),
  xy_contour_compensation: (v) => between(0, 1)(v.replace(/^-/, "")),
  precise_z_height: yes,
};
const IN_RANGES: typeof IN_AREAS = { ...IN_AREAS, layer_height: IN_PARTS.layer_height };

const settingsOf = (known: typeof IN_AREAS, where: string) =>
  z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .transform((given) => Object.fromEntries(Object.entries(given).map(([k, v]) => [k, typeof v === "boolean" ? String(Number(v)) : String(v)])))
    .superRefine((given, ctx) => {
      for (const [k, v] of Object.entries(given)) {
        if (!known[k]) ctx.addIssue(IN_PARTS[k] ? `${k} can only be set for a whole part, not for ${where}.` : `${k} isn't a setting we know. Known for ${where}: ${Object.keys(known).join(", ")}.`);
        else if (!known[k](v)) ctx.addIssue(`${k} can't be ${v}.`);
      }
    });

// "100%" in the profiles' own grid comes out as open diamonds (seen sliced, 2027-01-01): solid takes straight lines.
const solid = (s: Settings): Settings => (s.sparse_infill_density === "100%" ? { sparse_infill_pattern: "zig-zag", ...s } : s);

const KINDS = ["teeth", "bores", "holes"] as const;
const num3 = z.tuple([z.number(), z.number(), z.number()]);
// What an area covers: features by kind or number, or a shape by its place in the part's own axes, mm.
const place = z
  .object({
    at: z.union([z.enum(KINDS), z.array(z.number().int().positive()).min(1)]).optional(),
    box: z.tuple([num3, num3]).optional(),
    tube: z.object({ from: num3, to: num3, r: z.number().positive(), r0: z.number().min(0).default(0) }).optional(),
    wide: z.number().min(0.4).max(200).optional(), // mm of the part behind the teeth, or around the hole
  })
  .strict();
export const planSchema = z
  .object({
    down: num3.optional(), // the way that faces the bed, in the part's own axes
    settings: settingsOf(IN_PARTS, "a part").default({}),
    areas: z
      .array(
        place.extend({
          name: z.string().trim().min(1).max(60).optional(),
          settings: settingsOf(IN_AREAS, "an area").optional(),
          supports: z.enum(["none", "always"]).optional(),
        }),
      )
      .default([]),
    layers: z.array(z.object({ at: place.shape.at, from: z.number().min(0).optional(), to: z.number().positive().optional(), settings: settingsOf(IN_RANGES, "a height range") }).strict()).default([]),
    why: z.string().trim().max(1000).default(""),
  })
  .strict();
export type Plan = z.input<typeof planSchema>;

const WIDE = { teeth: 4, bores: 4, holes: 3 }; // mm, when a plan doesn't say
export class PlanError extends Error {}

const isOf = (kind: (typeof KINDS)[number]) => (f: Feature) => (kind === "teeth" ? f.kind === "teeth" : kind === "holes" ? f.kind === "hole" : ["bore", "hex", "spline"].includes(f.kind));
function pick(list: Feature[], at: NonNullable<z.output<typeof place>["at"]>): Feature[] {
  const got = typeof at === "string" ? list.filter(isOf(at)) : at.map((n) => list.find((f) => f.n === n) ?? fail(`There is no feature #${n}.`));
  return got.length ? got : fail(`This part has no ${at}.`);
}
const fail = (why: string): never => {
  throw new PlanError(why);
};
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// A closed tube along a line (r0 = 0: a full cylinder).
export function tube(a: V3, b: V3, r: number, r0 = 0, n = 72): Tris {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  const [e, f] = across([d[0] / l, d[1] / l, d[2] / l]);
  const pos: number[] = [];
  const idx: number[] = [];
  const put = (o: V3, rr: number, t: number) => pos.push(...[0, 1, 2].map((k) => o[k] + rr * (Math.cos(t) * e[k] + Math.sin(t) * f[k])));
  for (let i = 0; i < n; i++) {
    const t = (i / n) * 2 * Math.PI;
    put(a, r, t);
    put(b, r, t);
    if (r0) {
      put(a, r0, t);
      put(b, r0, t);
    }
  }
  const w = r0 ? 4 : 2;
  if (!r0) pos.push(...a, ...b);
  const [ma, mb] = [n * w, n * w + 1];
  for (let i = 0; i < n; i++) {
    const [p, q] = [i * w, ((i + 1) % n) * w];
    idx.push(p, q, q + 1, p, q + 1, p + 1);
    if (r0) idx.push(p + 2, q + 3, q + 2, p + 2, p + 3, q + 3, p, q + 2, q, p, p + 2, q + 2, p + 1, q + 1, q + 3, p + 1, q + 3, p + 3);
    else idx.push(ma, q, p, mb, p + 1, q + 1);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
function box(a: V3, b: V3): Tris {
  const lo = [0, 1, 2].map((k) => Math.min(a[k], b[k]));
  const hi = [0, 1, 2].map((k) => Math.max(a[k], b[k]));
  if (lo.some((x, k) => hi[k] - x < 0.05)) fail("An area's box has no thickness.");
  const pos = Array.from({ length: 8 }, (_, i) => [i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]]).flat();
  return { positions: new Float32Array(pos), indices: new Uint32Array([0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]) };
}
const longer = (f: Feature, by: number): [V3, V3] => {
  const l = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1], f.b[2] - f.a[2]);
  const at = (p: V3, s: number) => [0, 1, 2].map((k) => p[k] + ((f.b[k] - f.a[k]) / l) * s) as V3;
  return [at(f.a, -by), at(f.b, by)];
};
// A first plan from what the part has; Claude goes on from it. A pulley's rim solid behind its teeth, hex and
// spline bores solid around, tooth tips filled (the plain wall maker leaves them hollow), and no supports where they stick: in the grooves, screw holes, and bores that stand.
export function firstPlan(list: Feature[], down: V3): Plan {
  const stands = (f: Feature) => {
    const u = [0, 1, 2].map((k) => f.b[k] - f.a[k]) as V3;
    return Math.abs(dot(u, down)) / Math.hypot(...u) > 0.99;
  };
  const areas: NonNullable<Plan["areas"]> = [];
  const some = (fs: Feature[], area: Omit<(typeof areas)[number], "at">) => fs.length && areas.push({ at: fs.map((f) => f.n), ...area });
  some(list.filter((f) => f.kind === "teeth"), { settings: { sparse_infill_density: "100%" }, supports: "none" });
  some(list.filter((f) => f.kind === "hex" || f.kind === "spline"), { settings: { sparse_infill_density: "100%" } });
  some(list.filter((f) => f.kind === "hole" || (["bore", "hex", "spline"].includes(f.kind) && stands(f))), { supports: "none" });
  return { ...(list.some((f) => f.kind === "teeth") && { settings: { wall_generator: "arachne" } }), areas };
}

// `down`: the side it is laid on, as the plates have it.
export function cook(mesh: Tris, list: Feature[], down: V3, plan: z.output<typeof planSchema>): Recipe {
  const areas: Area[] = [];
  for (const a of plan.areas) {
    if ([a.at, a.box, a.tube].filter(Boolean).length !== 1) fail("An area needs one of `at`, `box` or `tube`.");
    const shown = Object.keys(a.settings ?? {}).length;
    if (!shown && !a.supports) fail("An area needs `settings` or `supports`.");
    const put = (name: string, type: Area["type"], m: Tris, settings: Settings = {}) => areas.push({ name: a.name ?? name, type, mesh: m, settings: solid(settings) });
    const supportType = a.supports === "always" ? "support_enforcer" : "support_blocker";
    if (a.box || a.tube) {
      const m = a.box ? box(...a.box) : tube(a.tube!.from, a.tube!.to, a.tube!.r, a.tube!.r0);
      if (shown) put("Area", "modifier_part", m, a.settings);
      if (a.supports) put(a.supports === "none" ? "No supports" : "Supports", supportType, m);
      continue;
    }
    for (const f of pick(list, a.at!)) {
      const teeth = f.kind === "teeth";
      const name = `${{ teeth: "Teeth", bore: "Bore", hole: "Hole", hex: "Hex bore", spline: "Spline bore", boss: "Round" }[f.kind]} #${f.n}`;
      if (shown) {
        const outside = teeth || f.kind === "boss";
        const wide = a.wide ?? (teeth ? WIDE.teeth : f.kind === "hole" ? WIDE.holes : WIDE.bores);
        // Past the surface by a hair, so no sliver is left to the part's own settings.
        const [r, r0] = outside ? [f.r + 0.2, Math.max(0, f.r0 - wide)] : [f.r + wide, Math.max(0, f.r0 - 0.2)];
        put(name, "modifier_part", tube(f.a, f.b, r, r0), a.settings);
      }
      if (a.supports) {
        // What needs holding up is the layer over the gap, so the block goes a little into the part. In teeth it
        // ends at their tips: a flange over them keeps its ring of supports outside, which peels off, while in
        // the grooves it sticks (Harel, 2027-01-01) and the flange bridges them by itself.
        const [p, q] = longer(f, 0.6);
        put(`${name}: ${a.supports === "none" ? "no supports" : "supports"}`, supportType, teeth ? tube(p, q, f.r, Math.max(0, f.r0 - 0.6)) : tube(p, q, f.r + 0.6));
      }
    }
  }

  const P = mesh.positions;
  let bed = -Infinity;
  let top = Infinity;
  for (let i = 0; i < P.length; i += 3) {
    const s = dot([P[i], P[i + 1], P[i + 2]], down);
    bed = Math.max(bed, s);
    top = Math.min(top, s);
  }
  const height = bed - top;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  const layers: LayerRange[] = [];
  for (const l of plan.layers) {
    if (!Object.keys(l.settings).length) fail("A height range needs `settings`.");
    let [from, to] = [l.from ?? 0, l.to ?? height];
    if (l.at) {
      const ends = pick(list, l.at).flatMap((f) => {
        const [a, b] = [bed - dot(f.a, down), bed - dot(f.b, down)];
        // Lying down, it takes its whole width.
        const u = [0, 1, 2].map((k) => f.b[k] - f.a[k]) as V3;
        const lying = f.r * Math.sqrt(Math.max(0, 1 - (dot(u, down) / Math.hypot(...u)) ** 2));
        return [Math.min(a, b) - lying, Math.max(a, b) + lying];
      });
      [from, to] = [Math.max(0, Math.min(...ends)), Math.min(height, Math.max(...ends))];
    }
    [from, to] = [r2(from), r2(Math.min(to, height))];
    if (to - from < 0.2) fail("A height range is thinner than a layer.");
    layers.push({ from, to, settings: solid(l.settings) });
  }
  layers.sort((a, b) => a.from - b.from);
  if (layers.some((l, i) => i && l.from < layers[i - 1].to - 1e-6)) fail("Two height ranges overlap.");
  return { settings: solid(plan.settings), areas, layers };
}

// What a plan sets, in a few words, for the pack's card: "teeth 100% infill, no supports · 0.12 mm layers at teeth".
const WORDS: Record<string, (v: string) => string | null> = {
  sparse_infill_density: (v) => `${v} infill`,
  sparse_infill_pattern: () => null,
  wall_loops: (v) => `${v} walls`,
  layer_height: (v) => `${v} mm layers`,
  brim_width: (v) => `${v} mm brim`,
  brim_type: (v) => (v === "no_brim" ? "no brim" : null),
  enable_support: (v) => (v === "1" ? "supports" : "no supports"),
  wall_generator: (v) => (v === "arachne" ? "thin spots filled" : null),
};
const settingWords = (s: Settings) => Object.entries(s).flatMap(([k, v]) => (WORDS[k] ? (WORDS[k](v) ?? []) : `${k.replaceAll("_", " ")} ${v}`));
export function planWords(plan: z.output<typeof planSchema>, list: Feature[]): string {
  const KIND = { teeth: "teeth", bore: "bore", hole: "holes", hex: "hex bore", spline: "spline bore", boss: "round outside" };
  const where = (at: z.output<typeof place>["at"]) => (typeof at === "string" ? at : [...new Set((at ?? []).flatMap((n) => list.find((f) => f.n === n)?.kind ?? []))].map((k) => KIND[k]).join(" and "));
  const supports = { none: "no supports", always: "supports" };
  return [
    settingWords(plan.settings).join(", "),
    ...plan.areas.map((a) => `${a.name ?? (where(a.at) || "an area")}: ${[...settingWords(a.settings ?? {}), ...(a.supports ? [supports[a.supports]] : [])].join(", ")}`),
    ...plan.layers.map((l) => `${settingWords(l.settings).join(", ")} ${l.at ? `at the ${where(l.at)}` : `from ${l.from ?? 0}${l.to ? ` to ${l.to}` : ""} mm up`}`),
  ]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 500);
}
