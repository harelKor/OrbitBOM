import { factsOf, inches, type Reading } from "@/lib/recognize/match";
import type { Senses } from "@/lib/recognize/reading";
import { durometerOf, sizeFit, wheelFacts } from "@/lib/recognize/wheel";
import { getCategory } from "@/lib/inventory/categories";
import type { InvCategory, Item } from "../types";
import type { Sight } from "./sight";

// What a wheel's own picture makes likely, read once as the window opens: its hardness by the rubber's
// colour, its size by the bore (lib/recognize/wheel.ts). It sorts our wheels, it never rules one out: light
// changes a colour, and a bore can be bushed.
const SIDE = 256;

export function leanOf(v: HTMLVideoElement, sight: Sight | null, s: Senses, items: Item[], cats: InvCategory[]): Reading["lean"] {
  const [likely] = s.kinds;
  const view = sight?.view;
  if (!likely || s.group !== "wheel" || likely.category !== "wheels" || !view?.mask || !view.box) return {};
  const sq = sight!.square();
  const c = document.createElement("canvas");
  c.width = c.height = SIDE;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(v, sq.x, sq.y, sq.side, sq.side, 0, 0, SIDE, SIDE);
  // The outline's small map, spread over the same square.
  const k = view.w / v.videoWidth;
  const at = (n: number, from: number) => Math.floor((from + ((n + 0.5) / SIDE) * sq.side) * k);
  const mask = new Float32Array(SIDE * SIDE);
  for (let y = 0; y < SIDE; y++)
    for (let x = 0; x < SIDE; x++) {
      const [mx, my] = [at(x, sq.x), at(y, sq.y)];
      if (mx >= 0 && my >= 0 && mx < view.w && my < view.h) mask[y * SIDE + x] = view.mask[my * view.w + mx];
    }
  const facts = wheelFacts(g.getImageData(0, 0, SIDE, SIDE).data, SIDE, mask);
  if (!facts) return {};
  const lean: Reading["lean"] = {};
  const hard = likely.type ? durometerOf(likely.type, facts.color) : null;
  if (hard) lean.durometer = { [hard]: facts.colorSure };
  if (facts.bore) lean.bore = { '1/2" Hex': 0.3, '3/8" Hex': 0.3 };
  if (facts.ratio) {
    // Each size we have, by the bore it comes with that fits best.
    const sizes: Record<string, number> = {};
    for (const i of items) {
      if (i.category !== likely.category) continue;
      const f = factsOf(i, getCategory(cats, i.category));
      const across = f.diameter && inches(f.diameter);
      const fit = across && f.bore ? sizeFit(facts.ratio, f.bore, across) : null;
      if (fit) sizes[f.diameter] = Math.max(sizes[f.diameter] ?? 0, fit);
    }
    if (Object.keys(sizes).length) lean.diameter = sizes;
  }
  return lean;
}
