import type { FabLock } from "@/lib/data/parts";
import type { QaFailNote } from "@/lib/qa/qa";
import type { MatchReason } from "@/lib/inventory/match";
import type { PartRow } from "@/lib/parts/changes";

// The shelf behind a part linked to an inventory item: the item's stock, what every active robot
// needs of it, how much of this part it covers, and what's left over. A COTS part with no item
// gets the item it most likely is instead.
// `need` is the robots' (every active robot's linked parts); `total` the item's whole need, the
// bigger of that and its Needed for Season. `restock`: the part is a card Inventory sent to refill
// the shelf, and `met` says the shelf already has the item's whole need.
export type Shelf = {
  itemId: string;
  itemName: string;
  sheet: boolean;
  inStock: number;
  need: number;
  total: number;
  newShort?: number; // New ones the item misses of its New season need (lib/inventory/season.ts)
  onOrder?: number; // a restock card's: units the item's other cards already order (ORD-2)
  coming?: number; // units of a refill order on its way that count for this part (it orders that many fewer)
  onOrderAll?: number; // every unit of the item on order and not arrived (usage's onOrder)
  ownOrder?: number; // this card's own part of onOrderAll
  covered: number;
  free: number;
  restock: boolean;
  met: boolean;
  thumbUrl: string | null; // the item's picture
  categoryThumb?: boolean; // thumbUrl is its category's picture (order pages), shown fainter
};
// `pending`: auto-link (or a member's Claude) suggested it and it waits in To Review; else the
// card's own guess from the part's name, Onshape part or product page.
export type ShelfSuggestion = { itemId: string; itemName: string; inStock: number; sheet: boolean; reason: MatchReason | "review"; pending?: boolean };

// What the BOM views get for each part.
export type CardPart = PartRow & {
  id: string;
  systemId: string;
  systemName: string;
  robotName?: string | null;
  isManual: boolean;
  onshapeName: string | null;
  pushedName?: string | null; // the name last written to Onshape (plan/part-naming.md)
  removedFromCadAt?: Date | string | null; // no longer in the system's Onshape assembly
  pendingName?: string | null; // a suggested new name waits for ✓ / ✕ (Robot A's letter bump)
  lastModifiedAt: Date;
  lastModifiedByName: string | null;
  files: { id: string; type: string; filename: string; onshape?: boolean }[];
  thumbUrl: string | null;
  modelKey: string | null; // the part's key in the robot's 3D model
  onshape?: string | null; // the part in Onshape at the BOM's version (the window's Onshape button)
  geometry?: { onshapeMaterial?: string; sheetMetal?: { flatPartId: string }; wallMm?: number; cut?: { clearedCm3: number } | null } | null;
  groups: { id: string; name: string; color: string | null }[];
  memberIds?: string[]; // set on a merged row
  qaParts?: CardPart[]; // a merged row: its parts waiting for QA (CardQa)
  fabFinishedAt?: Date | null; // first made (To Fab's Finished section)
  statusAt?: Date | string | null; // when its status last changed
  stageAt?: Date | string | null; // when it last arrived in a page's list (src/lib/seen.ts)
  hasDrawing?: boolean; // a fabrication drawing was made for it (system page → Drawings)
  drawingChecksLeft?: number | null; // its checklist's open lines; null = not checked yet (lib/drawing/checks.ts)
  drawingOutdated?: boolean; // the part changed in Onshape since that drawing was made
  drawingChanged?: boolean; // the drawing changed after release, not yet seen by the shop (lib/drawing/lock.ts)
  shelf?: Shelf | null;
  shelfSuggestion?: ShelfSuggestion | null;
  review?: boolean; // a suggestion (Suggest, auto-link, a member's Claude) waits in To Review
  rounded?: boolean; // that suggestion rounded the material to the nearest stock item (≈)
  fabLock?: FabLock | null; // the state it was released to fab at (plan/fab-version-lock.md)
  versionLabel?: string | null; // the BOM version the part is at ("V70"), on the window's Last edited line
  // Set on To Fab only: the card shows the locked state, downloads it, and tags a newer BOM change.
  // `bomQuantity`: the BOM's amount, as the card shows the released one.
  fabView?: { changed: boolean; bomQuantity?: number };
  // Shop Fab, Factory Fab and 3D Printing only: the failed QA the part is being made again after
  // (lib/qa/qa.ts withQaFails).
  qaFail?: QaFailNote | null;
  typeWarning?: string | null; // a COTS-typed part that is really made (lib/parts/dataChecks.ts)
  nameCollision?: boolean; // its part number is on a different shape in its system too
  restock?: boolean; // a card Inventory sent to orders: the order pages show it as the item itself
  spareOf?: string | null; // a spare copy (Robot A, Harel 2026-12-13): its card wears a SPARE tag
};

// The real part behind a row: a merged row's files and exports belong to its first member.
// The real parts behind a row, space-separated, for [data-part~=id] (Recent actions links).
export const partIds = (p: Pick<CardPart, "id" | "memberIds">) => (p.memberIds ?? [p.id]).join(" ");

export const ownerPartId = (p: Pick<CardPart, "id" | "memberIds">) => p.memberIds?.[0] ?? p.id;

type Linked = Partial<Pick<CardPart, "classification" | "shelf">>;

// The inventory item a bought part is: it shows as that item on every BOM page, with the item's
// name and picture, and its name opens the item's window (Harel, 2026-12-27). Null for a made part,
// whose item is only its material.
export const itemOfPart = (p: Linked) => (p.classification === "cots" ? (p.shelf ?? null) : null);

// The app has no part number field: a part goes by its name (the Onshape name unless renamed), a
// bought one by its inventory item's.
export function partTitle(p: Pick<CardPart, "displayName" | "onshapeName"> & Linked): string {
  return itemOfPart(p)?.itemName ?? p.displayName ?? p.onshapeName ?? "Unnamed part";
}

// A row's picture: a bought part's is its item's (not a category's stand-in while it has its own).
export const partPicture = (p: Pick<CardPart, "thumbUrl"> & Linked) => {
  const item = itemOfPart(p);
  return (item && !item.categoryThumb && item.thumbUrl) || p.thumbUrl || item?.thumbUrl || null;
};
