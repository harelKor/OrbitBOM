import { describe, expect, it } from "vitest";
import { DEFAULT_CATEGORIES } from "@/config/inventory";
import type { InvCategory } from "./categories";
import kept from "./fixtures/link-scores.json";
import { LINK_THRESHOLD, bestLinks, bestOf, linkCandidates, scoreLink, type LinkItem, type LinkPart } from "./linkScore";

const cats: InvCategory[] = DEFAULT_CATEGORIES.map((c) => ({ id: c.id, label: c.label, noun: c.noun, group: c.group, sheet: !!c.sheet, image: null, defaultLocationId: null, fields: c.fields }));
const cat = (id: string) => cats.find((c) => c.id === id);

const part = (over: Partial<LinkPart>): LinkPart => ({ id: "p", names: [], onshapeKey: null, docKey: null, urls: [], thumbHash: null, ...over });
const item = (over: Partial<LinkItem>): LinkItem => ({ id: "i", name: "", aliases: [], category: undefined, specs: {}, urls: [], onshapeKey: null, docKeys: [], thumbHashes: [], ...over });

const pulley36 = item({ id: "p36", name: '36T HTD 5mm 9mm wide 1/2" Hex Pulley', category: cat("pulleys"), specs: { teeth: "36", pitch: "HTD 5mm", width: "9", bore: '1/2" Hex' } });
const pulley24 = item({ id: "p24", name: '24T HTD 5mm 9mm wide 1/2" Hex Pulley', category: cat("pulleys"), specs: { teeth: "24", pitch: "HTD 5mm", width: "9", bore: '1/2" Hex' } });

describe("scoreLink", () => {
  it("is certain for the same Onshape part or product link", () => {
    expect(scoreLink(part({ onshapeKey: "d:e:p" }), item({ onshapeKey: "d:e:p" })).score).toBe(100);
    expect(scoreLink(part({ urls: ["https://www.wcproducts.com/x/"] }), item({ urls: ["https://wcproducts.com/x"] })).score).toBe(100);
  });
  it("links a half set-up part by the sizes and words in its name", () => {
    const s = scoreLink(part({ names: ["36t htd pulley 1/2 hex"] }), pulley36);
    expect(s.score).toBeGreaterThanOrEqual(LINK_THRESHOLD);
    expect(s.why.join(" ")).toContain("36");
  });
  it("rules out a size that disagrees", () => {
    expect(scoreLink(part({ names: ["36t htd pulley 1/2 hex"] }), pulley24).score).toBe(0);
  });
  it("links a part with the same picture as one already linked", () => {
    const s = scoreLink(part({ names: ["Part 7"], thumbHash: "f0f0f0f0f0f0f0f0" }), item({ name: "Kraken X60", thumbHashes: [{ hash: "f0f0f0f0f0f0f0f1", partName: "Kraken" }] }));
    expect(s.score).toBeGreaterThanOrEqual(LINK_THRESHOLD);
    expect(s.why[0]).toContain("same picture as Kraken");
  });
  it("doesn't link on one shared word", () => {
    expect(scoreLink(part({ names: ["Side plate"] }), item({ name: "Plate clamp bearing" })).score).toBeLessThan(LINK_THRESHOLD);
  });
});

describe("bestLinks", () => {
  it("picks the best item and skips rejected pairs and near ties", () => {
    const p = part({ id: "a", names: ["36T HTD 5mm Pulley"] });
    expect(bestLinks([p], [pulley36, pulley24]).map((l) => l.itemId)).toEqual(["p36"]);
    expect(bestLinks([p], [pulley36], (_, i) => i === "p36")).toEqual([]);
    // The same product entered twice isn't a near tie (Harel, 2026-11-06).
    const twin = { ...pulley36, id: "twin", docKeys: ["d:e"] };
    expect(bestLinks([p], [pulley36, twin]).map((l) => l.itemId)).toEqual(["twin"]);
    // Two different items that score alike are.
    const other = { ...pulley36, id: "other", name: '36T HTD 5mm 9mm wide 1/2" Hex Pulley (WCP)' };
    expect(bestLinks([part({ id: "b", names: ["36T HTD Pulley"] })], [pulley36, other])).toEqual([]);
  });
});

describe("names from Onshape and vendors", () => {
  const link = (name: string, i: LinkItem) => scoreLink(part({ names: [name] }), i).score;
  const screw = (id: string, name: string, kind: string, length: string) => item({ id, name, category: cat("fasteners"), specs: { kind, thread: "M5", length } });
  const shcs10 = screw("s10", "M5×10 גלילי", "SHCS (רגיל)", "10");
  const button10 = screw("b10", "M5×10 כיפה", "Button Head (כיפה)", "10");
  const flat10 = screw("f10", "M5×10 קוני", "Flat Head (קוני)", "10");

  it("links McMaster screws by thread, length and head, not the thread pitch", () => {
    const parts = ["Hex socket head cap screw M5x0.80 x 10", "Socket button head screw M5x0.8 x 10", "Hex socket countersunk head screw M5x0.8 x 10"].map((n, k) => part({ id: `p${k}`, names: [n] }));
    expect(bestLinks(parts, [shcs10, button10, flat10]).map((l) => l.itemId)).toEqual(["s10", "b10", "f10"]);
    expect(link("Hex socket head cap screw M5x0.80 x 12", shcs10)).toBe(0);
    expect(link("Hex socket head cap screw M5x0.80 x 10 x 22", shcs10)).toBeGreaterThanOrEqual(LINK_THRESHOLD);
  });

  it("links a screw only to the same thread, length and head (audit, 2026-11-20)", () => {
    // The shop's items often have no specs: only the name says which screw it is.
    const bare = (id: string, name: string) => item({ id, name, category: cat("fasteners"), thumbHashes: [{ hash: "f0f0f0f0f0f0f0f0", partName: "a screw" }] });
    const pic = { thumbHash: "f0f0f0f0f0f0f0f1" };
    const score = (name: string, i: LinkItem) => scoreLink(part({ names: [name], ...pic }), i).score;
    expect(score("Socket button head screw M5x0.8 x 35", bare("b", "M5×10 כיפה"))).toBe(0);
    expect(score("M5x6 button head screw", bare("b", "M5×10 כיפה"))).toBe(0);
    expect(score("Hex socket head cap screw M5x0.8 x 35", bare("s", "M5×20 גלילי"))).toBe(0);
    expect(score("Part 4", bare("b", "M5×10 כיפה"))).toBe(0);
    // McMaster's configurable screw is one Onshape part for every length: the key isn't enough.
    const keyed = { ...bare("b", "M5×10 כיפה"), onshapeKey: "d:e:p" };
    expect(scoreLink(part({ names: ["Socket button head screw M5x0.8 x 35"], onshapeKey: "d:e:p" }), keyed).score).toBe(0);
    expect(scoreLink(part({ names: ["Socket button head screw M5x0.8 x 10"], onshapeKey: "d:e:p" }), keyed).score).toBe(100);
    expect(score("Socket button head screw M5x0.8 x 35", bare("b", "M5×35 כיפה"))).toBeGreaterThanOrEqual(LINK_THRESHOLD);
    expect(link("Socket button head screw M5x0.8 x 35", bare("b", "M5×35 כיפה"))).toBeGreaterThanOrEqual(LINK_THRESHOLD);
  });

  it("reads 5M and 3M belt pitches", () => {
    const htd = item({ id: "h", name: "HTD 5mm Belt 225mm (45T) 9mm", category: cat("belts"), specs: { pitch: "HTD 5mm", teeth: "45", width: "9", groove: "Single" } });
    const gt2 = item({ id: "g", name: "GT2 3mm Belt 135mm (45T) 9mm", category: cat("belts"), specs: { pitch: "GT2 3mm", teeth: "45", width: "9", groove: "Single" } });
    expect(bestLinks([part({ names: ["45T 5M 9mm Wide Belt"] })], [htd, gt2]).map((l) => l.itemId)).toEqual(["h"]);
    expect(bestLinks([part({ names: ["45T 3M 9mm Wide Belt"] })], [htd, gt2]).map((l) => l.itemId)).toEqual(["g"]);
  });

  it("tells spur from bevel and aluminum from steel gears", () => {
    // The live Gears category has hidden Type and Material fields.
    const base = cat("gears")!;
    const gears: InvCategory = {
      ...base,
      fields: [
        ...base.fields,
        { id: "type", kind: "options", label: "Type", hidden: true, options: ["Spur", "Bevel", "Ball shifter"] },
        { id: "material", kind: "options", label: "Material", hidden: true, options: ["Aluminum", "Steel", "Plastic"] },
      ],
    };
    const spec = { dp: "20 DP", bore: '1/2" Hex', teeth: "40" };
    const plain = item({ id: "a", name: '20DP 40T 1/2" Hex Gear', category: gears, specs: spec });
    const steel = item({ id: "s", name: '20DP 40T 1/2" Hex Steel Gear', category: gears, specs: { ...spec, material: "Steel" } });
    const bevel = item({ id: "b", name: '20DP 40T 1/2" Hex Bevel Gear', category: gears, specs: { ...spec, type: "Bevel" } });
    expect(bestLinks([part({ names: ['40t Aluminum Spur Gear (20 DP, 1/2" Hex Bore)'] })], [plain, steel, bevel]).map((l) => l.itemId)).toEqual(["a"]);
  });

  it("reads wheel diameters and durometers, and bearing sizes", () => {
    const green = item({ id: "w", name: '2.25" Compliant Wheel, 1/2" Hex, 35A (Green)', category: cat("wheels"), specs: { type: "Compliant", diameter: '2.25"', bore: '1/2" Hex', durometer: "35A" } });
    const black = item({ id: "k", name: '2.25" Compliant Wheel, 1/2" Hex, 60A (Black)', category: cat("wheels"), specs: { type: "Compliant", diameter: '2.25"', bore: '1/2" Hex', durometer: "60A" } });
    expect(bestLinks([part({ names: ['2.25" Compliant Wheel (35A, 1" Wide, 1/2" Hex Bore)'] })], [green, black]).map((l) => l.itemId)).toEqual(["w"]);
    const bearing = item({ id: "r", name: "8x16x5 Flanged Bearing", category: cat("bearings"), specs: { bore: "8", od: "16", width: "5", flanged: "Flanged" } });
    expect(link("WCP Metric Ball Bearings – 1508 8mm ID x 16mm OD x 5mm WD", bearing)).toBeGreaterThanOrEqual(LINK_THRESHOLD);
    const bearing25 = item({ id: "r25", name: "25x32x4 Bearing", category: cat("bearings"), specs: { bore: "25", od: "32", width: "4" } });
    expect(link("25-32-4", bearing25)).toBeGreaterThanOrEqual(LINK_THRESHOLD);
  });

  it("doesn't take an accessory for its product", () => {
    expect(link("Kraken X60 Back Cap (WCP)", item({ name: "Kraken X60", category: cat("motors"), specs: { model: "Kraken X60" } }))).toBe(0);
  });

  it("never links Raw Stock by picture or Part Studio", () => {
    const filament = item({ name: "Bambu PLA – Black filament", category: cat("filament"), thumbHashes: [{ hash: "f0f0f0f0f0f0f0f0", partName: "a print" }], docKeys: ["d:e"] });
    expect(scoreLink(part({ names: ["25-32-4"], thumbHash: "f0f0f0f0f0f0f0f0", docKey: "d:e" }), filament).score).toBe(0);
  });
});

// A configurable gear Part Studio is one Onshape part for every size (Harel, 2026-12-21).
describe("configurable library parts", () => {
  const key = "d:e:JHD";
  it("doesn't link another tooth count through the same Onshape part", () => {
    const p = part({ names: ['62t Aluminum Spur Gear (20 DP, 1/2" Hex Bore)'], onshapeKey: key });
    expect(scoreLink(p, item({ name: '20DP 54T 1/2" Hex Gear', onshapeKey: key })).score).toBe(0);
  });
  it("still links the same tooth count, or a name with none", () => {
    const p = part({ names: ["54t Aluminum Spur Gear"], onshapeKey: key });
    expect(scoreLink(p, item({ name: '20DP 54T 1/2" Hex Gear', onshapeKey: key })).score).toBeGreaterThanOrEqual(100);
    expect(scoreLink(part({ names: ["Spur gear"], onshapeKey: key }), item({ name: "20DP 54T Gear", onshapeKey: key })).score).toBeGreaterThanOrEqual(100);
  });
  it("doesn't read a thread or a length as teeth", () => {
    const p = part({ names: ["M5x16 SHCS"], onshapeKey: key });
    expect(scoreLink(p, item({ name: "M5x16 SHCS", onshapeKey: key })).score).toBeGreaterThanOrEqual(100);
  });
});

// Every part against every item, as scored before names were read once per run (2026-12-28), when
// each pair read them again. A rule changed on purpose changes these lines too.
describe("kept scores", () => {
  const items = kept.items.map(({ cat: id, ...i }) => item({ ...(i as unknown as LinkItem), category: kept.categories.find((c) => c.id === id) as unknown as InvCategory | undefined }));
  const parts: LinkPart[] = kept.parts;
  const line = (l: { partId: string; itemId: string; score: number; why: string[] }) => `${l.partId} ${l.itemId} ${l.score} ${l.why.join(" | ")}`;
  const taken = new Set(kept.links.map((l) => l.split(" ").slice(0, 2).join(":")));
  const skip = (p: string, i: string) => taken.has(`${p}:${i}`);

  it("scores every pair the same", () => {
    const scores = parts.flatMap((p) => items.map((i) => ({ partId: p.id, itemId: i.id, ...scoreLink(p, i) })));
    expect(scores.filter((s) => s.score || s.why.length).map(line)).toEqual(kept.scores);
  });
  it("picks the same links, and the same ones after those", async () => {
    expect(bestLinks(parts, items).map(line)).toEqual(kept.links);
    expect(bestLinks(parts, items, skip).map(line)).toEqual(kept.withoutThose);
    const scored = await linkCandidates(parts, items);
    expect(bestOf(scored).map(line)).toEqual(kept.links);
    expect(bestOf(scored, skip).map(line)).toEqual(kept.withoutThose);
  });
  it("finds the same links for one item as a run over all of them", async () => {
    const of = (lines: string[], id: string) => lines.filter((l) => l.split(" ")[1] === id);
    for (const { id } of items) {
      const scored = await linkCandidates(parts, items, new Set([id]));
      expect(of(bestOf(scored).map(line), id)).toEqual(of(kept.links, id));
      expect(of(bestOf(scored, skip).map(line), id)).toEqual(of(kept.withoutThose, id));
    }
  });
});
