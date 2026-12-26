// Onshape's BOM can name a part (a Kraken X44) by another id of its Part Studio than the assembly it is
// drawn from, so the 3D had it and the steps that take it showed nothing. When one BOM part of a Part
// Studio isn't drawn, and one drawn part of that Part Studio isn't in the BOM, as many times as the BOM
// says, they are the same: its copies take the BOM part's key, and keep their mesh (`m`). Pure.
import type { ViewerModel } from "@/components/viewer/types";

type Row = { key: string; systemId: string; qty: number };
const studio = (key: string) => key.slice(0, key.lastIndexOf(":"));

export function bomKeys(model: ViewerModel, parts: readonly Row[]): ViewerModel {
  const drawn = new Set(model.placements.map((p) => p.k));
  const inBom = new Set(parts.map((p) => p.key));
  const missing = parts.filter((p) => p.key.includes(":") && !p.key.startsWith("id:") && !drawn.has(p.key));
  if (!missing.length) return model;
  const strays = new Map<string, number[]>(); // "<system>|<part studio>" → placements
  model.placements.forEach((p, i) => {
    if (inBom.has(p.k)) return;
    for (const id of model.groups?.[p.g ?? 0]?.systemIds ?? []) strays.set(`${id}|${studio(p.k)}`, [...(strays.get(`${id}|${studio(p.k)}`) ?? []), i]);
  });
  const key = new Map<number, string>();
  for (const row of missing) {
    const at = `${row.systemId}|${studio(row.key)}`;
    const own = strays.get(at) ?? [];
    if (own.length !== row.qty || new Set(own.map((i) => model.placements[i].k)).size !== 1) continue;
    if (missing.filter((r) => `${r.systemId}|${studio(r.key)}` === at).length > 1) continue;
    for (const i of own) key.set(i, row.key);
  }
  if (!key.size) return model;
  return { ...model, placements: model.placements.map((p, i) => (key.has(i) ? { ...p, k: key.get(i)!, m: p.k.slice(p.k.lastIndexOf(":") + 1) } : p)) };
}
