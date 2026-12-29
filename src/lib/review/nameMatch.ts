// Suggest's inventory search by part name (Harel, 2026-11-02). Parts the team makes are named
// with a part number ("1690-26-411-01A", "1691-26-431"); COTS and library parts keep a
// descriptive name ("Kraken X60", "18T HTD Pulley", "688ZZ Bearing", "M5x16 SHCS"). A part whose
// name says more than its part number is searched for in the inventory, and an item that clearly
// matches is suggested as its link. An item outside Raw Stock also makes the part COTS, with the
// item's category, product links and price. Everything waits in To Review.

import { bestOf, linkCandidates, type LinkItem, type LinkPart } from "@/lib/inventory/linkScore";
import type { CotsLink } from "@/db/schema";
import type { PartChanges } from "@/lib/parts/changes";
import { colorClash, type Rgb } from "./color";

// A team part number with optional prefix and suffix: 1690-26-411, 1690-26-411-01A, P1691-26-431B.
const PART_NUMBER = /\b[a-z]{0,3}\d{3,4}-\d{2}-\d{3,4}(?:[-_.]?[a-z0-9]{1,4})*\b/gi;
// What Onshape and designers add to a name that says nothing about the product.
const NOISE = /<\d+>|\(\d+\)|\[\d+\]|\b(?:part|body|copy|default|rev|ver|v)\s*\d*\b|\bpart\b|\bcopy\b/gi;

// The name with its part number and Onshape's numbering taken out.
export function descriptivePart(name: string | null | undefined): string {
  return (name ?? "").replace(PART_NUMBER, " ").replace(NOISE, " ").replace(/\s+/g, " ").trim();
}

// True when the name has words beyond a part number (a word with two letters or more).
export function isDescriptiveName(name: string | null | undefined): boolean {
  return /[a-z]{2}/i.test(descriptivePart(name));
}

// A name that says the part is bought (Harel, 2026-11-06): a tooth count ("18t", "125T") or a
// product word or vendor. A part with a team part number is made by the team, whatever else its
// name says ("1690-26-411-01A gear plate").
const PRODUCT =
  /\b\d+\s*t\b|\b(gears?|pulleys?|sprockets?|belts?|chains?|bearings?|wheels?|rollers?|motors?|encoders?|sensors?|cameras?|limelight|radio|battery|breakers?|kraken|falcon|neo|vortex|versaplanetary|maxplanetary|planetary|gearbox|screws?|bolts?|nuts?|washers?|rivets?|springs?|servos?|wcp|vex|andymark|thriftybot|rev)\b/i;
export function looksLikeProduct(name: string | null | undefined): boolean {
  if (!name || new RegExp(PART_NUMBER.source, "i").test(name)) return false;
  return isDescriptiveName(name) && PRODUCT.test(descriptivePart(name));
}

// A part named like a bought product that no inventory item matches: it's COTS (not something
// the shape rules turn into a CNC or laser job), without an item until one is added or linked.
export function productSetup(part: {
  classification: string;
  displayName: string | null;
  onshapeName: string | null;
  material: string | null;
  process1: string | null;
  addedProcesses?: unknown[];
}): { changes: PartChanges; reason: string } | null {
  const name = part.displayName ?? part.onshapeName;
  if (!looksLikeProduct(name)) return null;
  const changes: PartChanges = {};
  if (part.classification !== "cots") changes.classification = "cots";
  for (const f of ["material", "process1"] as const) if (part[f]) changes[f] = null;
  if (part.addedProcesses?.length) changes.addedProcesses = [];
  if (!Object.keys(changes).length) return null;
  // No word on which item it is: auto-link runs after Suggest and adds its own link and reason
  // (the card said "no inventory item matches" next to a link, audit 2026-11-20).
  return { changes, reason: `"${descriptivePart(name)}" is named like a bought part, so COTS` };
}

export type NameMatchPart = {
  id: string;
  displayName: string | null;
  onshapeName: string | null;
  cotsLinks: CotsLink[];
  unitPrice: number | null;
  color?: Rgb | null; // Onshape's colour of the part (geometry.color)
};
export type NameMatchItem = LinkItem & {
  group: string | null; // its category's group; "consumables" is Raw Stock
  categoryId: string | null;
  cotsLinks: CotsLink[];
  price: number | null;
  colors?: { partId: string; rgb: Rgb }[]; // the colours of parts already linked to it
};
// `clash`: the name matched this item, but the part's colour doesn't fit it (color.ts) and no
// other item fits either: the name is probably wrong, so the part is set up as one the team makes.
export type NameMatch = { item: NameMatchItem; why: string[]; clash?: string };

// Why a part's colour doesn't fit an item, or null.
export function itemColorClash(part: Pick<NameMatchPart, "id" | "color">, item: NameMatchItem): string | null {
  const seen = (item.colors ?? []).filter((c) => c.partId !== part.id).map((c) => c.rgb);
  return colorClash(part.color, [item.name, ...(item.aliases ?? [])], seen);
}

// Each descriptively named part's clearly best item, matched on its name with the part number
// left out. `skip` leaves out pairs someone rejected before. An item whose colour doesn't fit the
// part gives way to the next one that clears the bar; with none, the match comes back as a clash.
export async function matchByName(parts: NameMatchPart[], items: NameMatchItem[], skip: (partId: string, itemId: string) => boolean = () => false) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const partById = new Map(parts.map((p) => [p.id, p]));
  const linkParts: LinkPart[] = parts.flatMap((p) => {
    const name = p.displayName ?? p.onshapeName;
    if (!isDescriptiveName(name)) return [];
    const names = [...new Set([p.displayName, p.onshapeName].filter(isDescriptiveName).map((n) => descriptivePart(n)))];
    return [{ id: p.id, names, onshapeKey: null, docKey: null, urls: [], thumbHash: null }];
  });
  const out = new Map<string, NameMatch>();
  const clashing = new Set<string>();
  const scored = await linkCandidates(linkParts, items);
  for (const l of bestOf(scored, skip)) {
    const item = byId.get(l.itemId)!;
    const clash = itemColorClash(partById.get(l.partId)!, item);
    out.set(l.partId, { item, why: l.why, ...(clash ? { clash } : {}) });
    if (clash) clashing.add(l.partId);
  }
  if (clashing.size) {
    const fits = (partId: string, itemId: string) => !itemColorClash(partById.get(partId)!, byId.get(itemId)!);
    for (const l of bestOf(
      scored.filter((c) => clashing.has(c.partId)),
      (p, i) => skip(p, i) || !fits(p, i),
    ))
      out.set(l.partId, { item: byId.get(l.itemId)!, why: l.why });
  }
  return out;
}

// The setup a name match suggests: the link, and for an item outside Raw Stock the COTS type,
// category, links and price (links and price only where the part has none), with the material
// and processes an in-house guess left on it cleared. Raw Stock items are left to the rules, which
// link them as the part's material. Null when nothing would change.
export function nameMatchSetup(
  part: NameMatchPart & {
    classification: string;
    inventoryItemId?: string | null;
    material: string | null;
    process1: string | null;
    addedProcesses?: unknown[];
  },
  match: NameMatch,
): { changes: PartChanges; reason: string } | null {
  const { item } = match;
  if (item.group === "consumables") return null;
  const changes: PartChanges = {};
  if (part.inventoryItemId !== item.id) changes.inventoryItemId = item.id;
  if (part.classification !== "cots") changes.classification = "cots";
  if (item.categoryId) changes.cotsCategory = item.categoryId;
  if (!part.cotsLinks.length && item.cotsLinks.length) changes.cotsLinks = item.cotsLinks;
  if (part.unitPrice == null && item.price != null) changes.unitPrice = item.price;
  for (const f of ["material", "process1"] as const) if (part[f]) changes[f] = null;
  if (part.addedProcesses?.length) changes.addedProcesses = [];
  if (!changes.inventoryItemId && !changes.classification) return null;
  const name = descriptivePart(part.displayName ?? part.onshapeName);
  return { changes, reason: `"${name}" is the inventory item ${item.name} (${match.why.join(", ")}), so COTS` };
}
