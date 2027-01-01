// A 3D Printing batch's parts on plates: which side down, one material a plate, laid out by their real
// outlines with Auto Layout's nester. Pure; `npm run print` (scripts/print) runs it on a PC.
import { isPulley, MARK_TWO, OVERHANG, PLATE_GAP, PLATE_MARGIN, type BambuPrinter, type Bed } from "@/config/printPlates";
import { flattenMesh, layoutBox, nestOnSheets, placementMatrix, placePoint, type FlatPart, type Mat4, type Pt } from "@/lib/fab/layout";
import type { Recipe } from "./recipe";
import { sidesOf, type V3 } from "./side";
import type { Tris } from "./stl";

export type PlatePart = {
  id: string;
  name: string;
  quantity: number;
  material: string | null; // the base: "PLA", "PA612", "Onyx"
  high?: boolean; // its Onshape material's High infill
  mesh: Tris;
  down?: V3 | null; // the side it is to lie on
  recipe?: Recipe; // settings of its own (recipe.ts); none for the Markforged
};
// A part lying on its side: what's kept while only the amounts or another part change.
export type Laid = { part: PlatePart; flat: FlatPart; height: number; support: boolean };
export type Copy = { partId: string; copy: number; m: Mat4; outline: Pt[] }; // where it lies on the bed, mm
export type Plate = { material: string; pulleys: boolean; copies: Copy[]; height: number };
export type Plates = { plates: Plate[]; left: { partId: string; why: string }[] };

export function lay(part: PlatePart, markforged: boolean): Laid | null {
  const sides = sidesOf(part.mesh, markforged ? OVERHANG.markforged : OVERHANG.bambu);
  const down = part.down ?? sides[0]?.down ?? null;
  const flat = flattenMesh(part.mesh.positions.map((x) => x / 1000), part.mesh.indices, down);
  if (!flat) return null;
  const side = sides.find((s) => s.down.every((x, k) => Math.abs(x - flat.down[k]) < 0.01));
  return { part, flat: { ...flat, partId: part.id, name: part.name, quantity: part.quantity }, height: flat.thickness, support: !side || side.support > 1 };
}

// "PA-612 Black" → PA612: the base a profile is known by.
export function baseMaterial(material: string | null): string | null {
  const m = material?.toUpperCase().replace(/PA[\s_-]*6[\s_-]*12/, "PA612") ?? "";
  return ["PA612", "PLA", "PETG", "TPU", "ABS", "ASA", "ONYX"].find((b) => new RegExp(`\\b${b}\\b`).test(m)) ?? null;
}

// `gap`: mm between two parts; more when their supports turned out to run into each other.
export function makePlates(laid: Laid[], printer: BambuPrinter | null, gap = PLATE_GAP): Plates {
  const bed: Bed = printer?.bed ?? MARK_TWO;
  const [x0, x1] = bed.from ?? [0, bed.w];
  const left: Plates["left"] = [];
  const groups = new Map<string, { material: string; pulleys: boolean; list: Laid[] }>();
  for (const l of laid) {
    if (!l.part.quantity) continue;
    const base = baseMaterial(l.part.material);
    // One without a material is taken as the plainest: PLA, or the Markforged's Onyx.
    const material = printer ? (base ?? "PLA") : "Onyx";
    if (printer && !printer.filaments[material]) left.push({ partId: l.part.id, why: `Bambu Studio has no ${material === "ONYX" ? "Onyx" : material} profile for the ${printer.name}` });
    else if (l.height > bed.h + 1e-6) left.push({ partId: l.part.id, why: `Too tall for the ${printer?.name ?? "Markforged"}` });
    else {
      const pulleys = !printer && isPulley(l.part.name);
      const key = `${material}|${pulleys}`;
      const g = groups.get(key) ?? { material, pulleys, list: [] };
      g.list.push(l);
      groups.set(key, g);
    }
  }
  const plates: Plate[] = [];
  for (const g of groups.values()) {
    const { sheets, tooBig } = nestOnSheets(g.list.map((l) => l.flat), x1 - x0, bed.d, gap, PLATE_MARGIN);
    tooBig.forEach((partId) => left.push({ partId, why: `Too big for the ${printer?.name ?? "Markforged"}` }));
    const byId = new Map(g.list.map((l) => [l.part.id, l]));
    for (const sheet of sheets) {
      // In the middle of the bed, where it's flattest and warmest.
      const box = layoutBox(g.list.map((l) => l.flat), sheet.placements);
      const [dx, dy] = [x0 + (x1 - x0 - box.x0 - box.x1) / 2, (bed.d - box.y0 - box.y1) / 2];
      const copies = sheet.placements.map((p) => {
        const { flat } = byId.get(p.partId)!;
        const q = { ...p, x: p.x + dx, y: p.y + dy };
        return { partId: p.partId, copy: p.copy, m: placementMatrix(flat, q), outline: flat.outline.map((pt) => placePoint(pt, q)) };
      });
      plates.push({ material: g.material, pulleys: g.pulleys, copies, height: Math.max(...copies.map((c) => byId.get(c.partId)!.height)) });
    }
  }
  return { plates, left };
}

// "3 × Hub, 2 × Cap": what's on a plate, in the order it was laid.
export function plateParts(plate: Plate): { partId: string; count: number }[] {
  const n = new Map<string, number>();
  plate.copies.forEach((c) => n.set(c.partId, (n.get(c.partId) ?? 0) + 1));
  return [...n].map(([partId, count]) => ({ partId, count }));
}
