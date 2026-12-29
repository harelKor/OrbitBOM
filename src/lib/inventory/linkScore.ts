// Auto-link's guess of which inventory item a BOM part is (Harel, 2026-10-23: "based on any of
// the part's details that might relate them, even if the part isn't fully configured"). Each
// signal adds points; a size in the part's name that disagrees with the item rules the pair out.
// Every guess waits in To Review until someone approves it.

import { hashDistance } from "@/lib/images/dhash";
import type { InvCategory } from "./categories";
import { fastenerMatch, itemFastener, partFastener, type Fastener } from "./fastener";
import { normName, normUrl } from "./match";
import { parseSpecs, tokens } from "./quick";

export type LinkPart = {
  id: string;
  names: string[]; // its name and Onshape name
  onshapeKey: string | null; // did:eid:partId
  docKey: string | null; // did:eid, its Part Studio
  urls: string[];
  thumbHash: string | null;
};
export type LinkItem = {
  id: string;
  name: string;
  aliases: string[];
  category: InvCategory | undefined;
  specs: Record<string, string>;
  urls: string[];
  onshapeKey: string | null;
  // From the parts already linked to it.
  docKeys: string[];
  thumbHashes: { hash: string; partName: string }[];
};

export const LINK_THRESHOLD = 40;
const CERTAIN = 100;
// Words that say nothing about which product it is.
const FILLER = new Set(["part", "parts", "the", "a", "an", "and", "with", "for", "of", "copy", "new", "assy", "assembly", "default", "body"]);

const words = (s: string) => new Set(tokens(s).filter((w) => !FILLER.has(w) && !/^\d+$/.test(w)));

// A run compares every unlinked part with every item (season size: over a million pairs), so what
// a name says is read once per part and once per item (readPart, readItem), never once per pair.
type ReadName = { plain: string; words: Set<string> };
const readName = (name: string): ReadName => ({ plain: normName(name), words: words(name) });

// How alike two names are, 0..1: half how much of the shorter name the other has, half overlap.
function nameLikeness(a: ReadName, b: ReadName) {
  if (a.plain && a.plain === b.plain) return 1;
  const [A, B] = [a.words, b.words];
  if (!A.size || !B.size) return 0;
  let both = 0;
  for (const w of A) if (B.has(w)) both++;
  if (both < Math.min(2, A.size, B.size)) return 0;
  return 0.5 * (both / Math.min(A.size, B.size)) + 0.5 * (both / (A.size + B.size - both));
}

// "25×50" and "50x25" are the same box tube profile.
const norm = (v: string) => {
  const s = v.trim().toLowerCase().replace(/\s+/g, " ").replace(/\s*[×*]\s*|\s+x\s+/g, "x");
  const dims = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)(.*)$/.exec(s);
  return dims ? `${[Number(dims[1]), Number(dims[2])].sort((p, q) => p - q).join("x")}${dims[3]}` : s;
};

// Three sizes or more that all agree (thread, length and head; teeth, pitch and width) name the
// product even when the words don't: the shop's "M5×10 גלילי" is McMaster's "Hex socket head cap
// screw M5x0.80 x 10" (Harel, 2026-11-06).
const FULL_SPECS = 3;
const FULL_SPECS_BONUS = 16;
// Thread, length and head all agreeing name the screw, whatever language the names are in.
const FASTENER_MATCH = 40;
// Words that make a part something that goes on the product, not the product: "Kraken X60 Back
// Cap" isn't a Kraken X60. Ruled out unless two sizes or more agree.
const ACCESSORY = /\b(caps?|covers?|mounts?|brackets?|housings?|guards?|clamps?|holders?|cases?|plates?|inserts?)\b/i;

// What a part's names say in one category's terms. `sizes`: the values of its fields. `hidden`:
// what they name of a hidden option field (a gear's Spur / Bevel, Aluminum / Steel).
type ReadSizes = { sizes: { field: string; value: string; norm: string }[]; hidden: { field: string; norms: Set<string> }[] };
type ReadPart = {
  part: LinkPart;
  names: ReadName[];
  words: Set<string>;
  fastener: Fastener | null;
  teeth: Set<number>;
  urls: Set<string>;
  accessories: string[];
  byCategory: Map<InvCategory, ReadSizes>; // filled as items of a category come up
};
type ReadItem = {
  item: LinkItem;
  specs: LinkItem["specs"]; // itemSpecs
  names: ReadName[];
  lower: string[];
  fastener: Fastener | null;
  teeth: Set<number>;
  urls: string[];
  doc: string | undefined;
  norms: Map<string, string>; // its values as `norm` writes them, filled as they're asked for
  twin: string;
  linked: number;
};

function readPart(part: LinkPart): ReadPart {
  return {
    part,
    names: part.names.map(readName),
    words: new Set(part.names.flatMap((n) => tokens(n))),
    fastener: partFastener(part.names),
    teeth: teethIn(part.names),
    urls: new Set(part.urls.map(normUrl)),
    accessories: part.names.flatMap((n) => ACCESSORY.exec(n)?.[0].toLowerCase() ?? []),
    byCategory: new Map(),
  };
}

function readItem(item: LinkItem): ReadItem {
  const names = [item.name, ...item.aliases];
  return {
    item,
    specs: itemSpecs(item),
    names: names.map(readName),
    lower: names.map((n) => n.toLowerCase()),
    fastener: itemFastener({ name: item.name, specs: item.specs, categoryId: item.category?.id }),
    teeth: teethIn(names),
    urls: item.urls.map(normUrl),
    doc: item.onshapeKey?.split(":").slice(0, 2).join(":"),
    norms: new Map(),
    twin: twinKey(item),
    linked: linkedCount(item),
  };
}

function readSizes(part: ReadPart, category: InvCategory): ReadSizes {
  const kept = part.byCategory.get(category);
  if (kept) return kept;
  const read: ReadSizes = {
    sizes: part.part.names.flatMap((n) => Object.entries(parseSpecs(n, category)).map(([field, value]) => ({ field, value, norm: norm(value) }))),
    hidden: category.fields.flatMap((f) => {
      if (!f.hidden || f.kind !== "options") return [];
      const named = (f.options ?? []).filter((o) => tokens(o).length && tokens(o).every((t) => part.words.has(t)));
      return named.length ? [{ field: f.id, norms: new Set(named.map(norm)) }] : [];
    }),
  };
  part.byCategory.set(category, read);
  return read;
}

// The item's value of a field as `norm` writes it, or null when it has none.
function valueOf({ specs, norms }: ReadItem, field: string): string | null {
  const mine = specs[field];
  if (!mine) return null;
  if (!norms.has(field)) norms.set(field, norm(mine));
  return norms.get(field)!;
}

// A belt item named by its length ("HTD 5mm Belt 684mm 9mm") has as many teeth as its length over
// the pitch; a length that doesn't divide is no tooth count a part could name.
function itemSpecs(item: LinkItem): Record<string, string> {
  const { specs } = item;
  if (item.category?.id !== "belts" || specs.teeth || !specs.length) return specs;
  const pitch = /(\d+(?:\.\d+)?)\s*mm/.exec(specs.pitch ?? "")?.[1];
  const teeth = pitch ? Number(specs.length) / Number(pitch) : NaN;
  return { ...specs, teeth: Number.isInteger(teeth) ? String(teeth) : `${specs.length}mm` };
}

type Score = { score: number; why: string[] };
export const scoreLink = (part: LinkPart, item: LinkItem): Score => scorePair(readPart(part), readItem(item));

const NO: Score = { score: 0, why: [] };
function scorePair(p: ReadPart, i: ReadItem): Score {
  const { part } = p;
  const { item } = i;
  // A screw is linked only to the same screw: thread, length and head, checked before the same
  // Onshape part (audit, 2026-11-20: McMaster's configurable screws are one Onshape part for
  // every length, so an M5×35 button head was suggested as the "M5×10 כיפה" linked before).
  const fastener = fastenerMatch(p.fastener, i.fastener);
  if (fastener.result === "clash") return NO;
  // Sizes in the part's name must agree with the item's, checked before the same Onshape part too:
  // a configurable library Part Studio is one Onshape part for every size, so a 62T gear was
  // linked to the 54T gear linked before (Harel, 2026-12-21).
  const agree = sizeAgreement(p, i);
  if (agree === null || teethClash(p, i)) return NO;
  if (part.onshapeKey && part.onshapeKey === item.onshapeKey) return { score: CERTAIN, why: ["same Onshape part"] };
  if (p.urls.size && i.urls.some((u) => p.urls.has(u))) return { score: CERTAIN, why: ["same product link"] };

  let score = 0;
  const why: string[] = [];
  if (fastener.result === "match") {
    score += FASTENER_MATCH;
    why.push(fastener.why);
  }

  if (agree.length) {
    score += 12 * agree.length + (agree.length >= FULL_SPECS ? FULL_SPECS_BONUS : 0);
    why.push(`${agree.join(", ")} match`);
  }
  if (agree.length < 2 && p.accessories.some((w) => !i.lower.some((m) => m.includes(w)))) return NO;

  let likeness = 0;
  for (const n of p.names) for (const m of i.names) likeness = Math.max(likeness, nameLikeness(n, m));
  if (likeness > 0) {
    score += Math.round(50 * likeness);
    why.push(likeness === 1 ? "same name" : "similar name");
  }

  // Raw Stock is what a part is cut from, not what it is: its picture or Part Studio says nothing
  // (small parts' thumbnails look alike; a bearing linked to PLA filament). Suggest's shape rules
  // link in-house parts to Raw Stock.
  if (item.category?.group === "consumables") return { score, why };

  if (part.thumbHash) {
    const twin = item.thumbHashes.find((t) => hashDistance(t.hash, part.thumbHash!) <= 5);
    if (twin) {
      score += 45;
      why.push(`same picture as ${twin.partName}`);
    }
  }

  if (part.docKey && (part.docKey === i.doc || item.docKeys.includes(part.docKey))) {
    score += 15;
    why.push("same Onshape library document");
  }
  return { score, why };
}

// The sizes in the part's names that agree with the item's specs, or null when one disagrees.
// A hidden option the names give one way and the item the other disagrees too.
function sizeAgreement(p: ReadPart, i: ReadItem): string[] | null {
  const agree: string[] = [];
  if (!i.item.category) return agree;
  const { sizes, hidden } = readSizes(p, i.item.category);
  for (const s of sizes) {
    const mine = valueOf(i, s.field);
    if (mine === null) continue;
    if (mine !== s.norm) return null;
    if (!agree.includes(s.value)) agree.push(s.value);
  }
  for (const h of hidden) if (i.item.specs[h.field] && !h.norms.has(valueOf(i, h.field)!)) return null;
  return agree;
}

// Tooth counts ("62t", "54T", "36 teeth") in the part's names and the item's name or aliases that
// share none: another gear, pulley or sprocket, whatever its category says.
const TEETH = /(?:^|[^a-z0-9.])(\d{1,3})\s*(?:t|teeth|tooth)(?![a-z])/gi;
const teethIn = (names: string[]) => new Set(names.flatMap((n) => [...n.matchAll(TEETH)].map((m) => Number(m[1]))));
function teethClash(p: ReadPart, i: ReadItem): boolean {
  if (!p.teeth.size || !i.teeth.size) return false;
  for (const t of p.teeth) if (i.teeth.has(t)) return false;
  return true;
}

// Two items with the same name and specs are the same product entered twice ("24T 9mm HTD
// Pulley" ×4): they don't make each other a near tie; the one with more linked parts wins.
const twinKey = (i: LinkItem) => `${normName(i.name)}|${JSON.stringify(Object.entries(i.specs).sort())}`;
const linkedCount = (i: LinkItem) => i.docKeys.length + i.thumbHashes.length;

// Every item that clears the bar for each part, best first: `bestOf` picks from it, as often as
// needed. `wanted`: only parts one of these items clears the bar for (a run for one new item asks
// nothing about the others, but a near tie with any item still counts for the ones it does).
export type LinkCandidates = { partId: string; scored: { item: ReadItem; score: number; why: string[] }[] }[];

function* scoreParts(parts: LinkPart[], items: LinkItem[], wanted?: Set<string>): Generator<LinkCandidates[number] | null> {
  const read = items.map(readItem);
  const asked = wanted && read.filter((i) => wanted.has(i.item.id));
  for (const part of parts) {
    const p = readPart(part);
    if (asked && !asked.some((i) => scorePair(p, i).score >= LINK_THRESHOLD)) {
      yield null;
      continue;
    }
    const scored = read
      .map((item) => ({ item, ...scorePair(p, item) }))
      .filter((s) => s.score >= LINK_THRESHOLD)
      .sort((a, b) => b.score - a.score || b.item.linked - a.item.linked || a.item.item.id.localeCompare(b.item.item.id));
    yield scored.length ? { partId: part.id, scored } : null;
  }
}

// How long one go may hold the server's one CPU.
const TURN_MS = 40;
// The same, letting other requests in between parts.
export async function linkCandidates(parts: LinkPart[], items: LinkItem[], wanted?: Set<string>): Promise<LinkCandidates> {
  const out: LinkCandidates = [];
  let since = performance.now();
  for (const c of scoreParts(parts, items, wanted)) {
    if (c) out.push(c);
    if (performance.now() - since < TURN_MS) continue;
    await new Promise((go) => setTimeout(go));
    since = performance.now();
  }
  return out;
}

// Each part's best item, when it clears the bar and no other item comes close.
export function bestOf(candidates: LinkCandidates, skip: (partId: string, itemId: string) => boolean = () => false) {
  return candidates.flatMap(({ partId, scored }) => {
    const seen = new Set<string>();
    const [best, next] = scored.filter((s) => !skip(partId, s.item.item.id) && !seen.has(s.item.twin) && !!seen.add(s.item.twin));
    if (!best || (next && best.score < CERTAIN && next.score > best.score - 5)) return [];
    return [{ partId, itemId: best.item.item.id, score: Math.min(best.score, CERTAIN), why: best.why }];
  });
}

// The two in one go, for a few parts.
export const bestLinks = (parts: LinkPart[], items: LinkItem[], skip?: (partId: string, itemId: string) => boolean) =>
  bestOf([...scoreParts(parts, items)].filter((c) => c !== null), skip);
