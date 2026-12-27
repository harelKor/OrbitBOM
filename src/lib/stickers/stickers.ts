import "server-only";
import { eq, inArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { StickerMade, ReleasedSnapshot } from "@/db/schema";
import { listCategories } from "@/lib/data/categories";
import { isReleased } from "@/lib/drawing/lock";
import { categoryOf, getCategory, specLine } from "@/lib/inventory/categories";
import { isDoor } from "@/lib/inventory/places";
import { versionLabel } from "@/lib/versions/label";
import { shapeChanged } from "@/lib/versions/shapeChanged";
import { newCode } from "./code";
import type { StickerContent } from "./layout";
import { verdict, type PartNow, type Verdict } from "./state";

const { stickers, parts, systems, robots, partDrawings, partVersions, systemVersions, inventoryItems, inventoryLocations } = schema;

// Stickers with a QR code (Harel, 2026-12-24, plan/part-stickers.md): what a part's or an item's says
// and its code.

// `changed`: the part moved on since it was released, so the sticker says what was made, not what the
// BOM has now; the print window asks first. `key`: the part or item it's for.
export type StickerDraft = { key: string; content: StickerContent; changed: boolean };

export const madeOf = (s: ReleasedSnapshot): StickerMade => ({ name: s.name, quantity: s.quantity, material: s.material, shapeSig: s.shapeSig, versionLabel: s.versionLabel, at: s.at });

// Shown on the preview before a code exists: never saved, never printed.
const NO_CODE = "22222222";

// A Project's one hidden system has the project's own name: said once.
const placeOf = (system: string | null, robot: string | null) => [...new Set([system, robot])].filter(Boolean).join(", ");

// Only released made parts: before that nothing says what the shop should make. In the order asked.
async function releasedParts(ids: string[]) {
  if (!ids.length) return [];
  const rows = await db
    .select({ part: parts, system: systems.name, robot: robots.name })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .leftJoin(robots, eq(robots.id, sql`coalesce(${parts.robotId}, ${systems.robotId})`))
    .where(inArray(parts.id, ids));
  const at = new Map(ids.map((id, i) => [id, i]));
  return rows.filter((r) => isReleased(r.part)).sort((a, b) => at.get(a.part.id)! - at.get(b.part.id)!);
}
type Released = Awaited<ReturnType<typeof releasedParts>>[number];

const partContent = (code: string, made: StickerMade, r: { system: string | null; robot: string | null }): StickerContent => ({
  kind: "part",
  code,
  name: made.name ?? "Unnamed part",
  version: made.versionLabel,
  quantity: made.quantity,
  place: placeOf(r.system, r.robot),
});

const outOfDate = ({ part }: Released) => shapeChanged(part.releasedSnapshot!.shapeSig, part.shapeSig) || part.releasedSnapshot!.quantity !== part.quantity;

async function itemContent(itemId: string, code: string): Promise<StickerContent | null> {
  const [[item], cats] = await Promise.all([db.select({ name: inventoryItems.name, category: inventoryItems.category, specs: inventoryItems.specs }).from(inventoryItems).where(eq(inventoryItems.id, itemId)), listCategories()]);
  if (!item) return null;
  const cat = getCategory(cats, categoryOf(item, cats));
  return { kind: "item", code, name: item.name, spec: specLine(cat, item.specs), category: cat?.label ?? "" };
}

export async function draftPartStickers(partIds: string[]): Promise<StickerDraft[]> {
  return (await releasedParts(partIds)).map((r) => ({ key: r.part.id, content: partContent(NO_CODE, madeOf(r.part.releasedSnapshot!), r), changed: outOfDate(r) }));
}
export async function draftItemSticker(itemId: string): Promise<StickerDraft[]> {
  const content = await itemContent(itemId, NO_CODE);
  return content ? [{ key: itemId, content, changed: false }] : [];
}

// A part's code for the state it's released at now: the same release always gets the same one (the
// unique index settles two people printing at once). A new release gets a new code, so the pieces
// cut before it keep saying what they are.
export async function partStickers(partIds: string[]): Promise<StickerDraft[]> {
  const rows = await releasedParts(partIds);
  if (!rows.length) return [];
  const made = new Map(rows.map((r) => [r.part.id, madeOf(r.part.releasedSnapshot!)]));
  await db
    .insert(stickers)
    .values(rows.map((r) => ({ code: newCode(), partId: r.part.id, name: made.get(r.part.id)!.name ?? "Unnamed part", made: made.get(r.part.id)! })))
    .onConflictDoNothing();
  const kept = await db.select({ code: stickers.code, partId: stickers.partId, made: stickers.made }).from(stickers).where(inArray(stickers.partId, rows.map((r) => r.part.id)));
  return rows.flatMap((r) => {
    const mine = kept.find((k) => k.partId === r.part.id && k.made?.at === made.get(r.part.id)!.at);
    return mine ? [{ key: r.part.id, content: partContent(mine.code, mine.made!, r), changed: outOfDate(r) }] : [];
  });
}

// An item keeps one code for good.
export async function itemSticker(itemId: string): Promise<StickerDraft[]> {
  const content = await itemContent(itemId, NO_CODE);
  if (!content) return [];
  await db.insert(stickers).values({ code: newCode(), itemId, name: content.name }).onConflictDoNothing();
  const [row] = await db.select({ code: stickers.code }).from(stickers).where(eq(stickers.itemId, itemId));
  return row ? [{ key: itemId, content: { ...content, code: row.code }, changed: false }] : [];
}

// A place's code, for good too: read by Scan, it shows what's kept there (Harel, 2026-12-27). A door on a
// 360° picture holds nothing.
async function placeContent(placeId: string, code: string): Promise<StickerContent | null> {
  const [place] = await db.select().from(inventoryLocations).where(eq(inventoryLocations.id, placeId));
  if (!place || isDoor(place)) return null;
  const [zone] = place.parentId ? await db.select({ name: inventoryLocations.name }).from(inventoryLocations).where(eq(inventoryLocations.id, place.parentId)) : [];
  return { kind: "place", code, name: place.name, zone: zone?.name ?? "" };
}
export async function draftPlaceSticker(placeId: string): Promise<StickerDraft[]> {
  const content = await placeContent(placeId, NO_CODE);
  return content ? [{ key: placeId, content, changed: false }] : [];
}
export async function placeSticker(placeId: string): Promise<StickerDraft[]> {
  const content = await placeContent(placeId, NO_CODE);
  if (!content) return [];
  await db.insert(stickers).values({ code: newCode(), placeId, name: content.name }).onConflictDoNothing();
  const [row] = await db.select({ code: stickers.code }).from(stickers).where(eq(stickers.placeId, placeId));
  return row ? [{ key: placeId, content: { ...content, code: row.code }, changed: false }] : [];
}

export async function markPrinted(printed: { code: string; copies: number }[], memberId: string) {
  for (const p of printed) {
    await db
      .update(stickers)
      .set({ printedAt: new Date(), printedBy: memberId, copies: sql`${stickers.copies} + ${p.copies}` })
      .where(eq(stickers.code, p.code));
  }
}

// What a scan shows. A part's: is it still right, and where the part stands now is the caller's to add.
export type Scanned =
  | { kind: "item"; itemId: string; name: string; gone: boolean }
  | { kind: "place"; placeId: string; name: string; gone: boolean }
  | { kind: "part"; partId: string; name: string; made: StickerMade; verdict: Verdict; bom: { label: string; at: string } | null };

export async function scanSticker(code: string): Promise<Scanned | null> {
  const [s] = await db.select().from(stickers).where(eq(stickers.code, code));
  if (!s) return null;
  if (s.itemId) {
    const [item] = await db.select({ id: inventoryItems.id }).from(inventoryItems).where(eq(inventoryItems.id, s.itemId));
    return { kind: "item", itemId: s.itemId, name: s.name, gone: !item };
  }
  if (s.placeId) {
    const [place] = await db.select({ name: inventoryLocations.name }).from(inventoryLocations).where(eq(inventoryLocations.id, s.placeId));
    return { kind: "place", placeId: s.placeId, name: place?.name ?? s.name, gone: !place };
  }
  if (!s.partId || !s.made) return null;
  const { now, bom } = await partNow(s.partId);
  return { kind: "part", partId: s.partId, name: s.name, made: s.made, verdict: verdict(s.made, now), bom };
}

async function partNow(partId: string): Promise<{ now: PartNow | null; bom: { label: string; at: string } | null }> {
  const read = async (id: string) =>
    (
      await db
        .select({ part: parts, lock: partDrawings.lock, seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, currentVersionId: systems.currentVersionId })
        .from(parts)
        .leftJoin(partDrawings, eq(partDrawings.partId, parts.id))
        .leftJoin(systems, eq(systems.id, parts.systemId))
        .leftJoin(partVersions, eq(partVersions.id, parts.versionRowId))
        .leftJoin(systemVersions, eq(systemVersions.id, partVersions.versionId))
        .where(eq(parts.id, id))
    )[0];
  const own = await read(partId);
  if (!own) return { now: null, bom: null };
  // A spare copy never updates: its shape is judged by the part it's a spare of.
  const real = own.part.spareOf ? ((await read(own.part.spareOf)) ?? own) : own;
  const gone = (p: typeof own.part) => (p.dismissedAt ? "dismissed" : p.removedFromCadAt ? "removed" : null);
  const [v] = real.currentVersionId
    ? await db.select({ seq: systemVersions.seq, onshapeRef: systemVersions.onshapeRef, at: systemVersions.committedAt }).from(systemVersions).where(eq(systemVersions.id, real.currentVersionId))
    : [];
  return {
    now: {
      name: own.part.displayName ?? own.part.onshapeName,
      quantity: own.part.quantity,
      material: own.part.material,
      shapeSig: real.part.shapeSig,
      versionLabel: real.onshapeRef || real.seq !== null ? versionLabel({ seq: real.seq, onshapeRef: real.onshapeRef }) : null,
      gone: gone(own.part) ?? gone(real.part),
      drawingChangedAt: real.lock?.changedAt ?? null,
    },
    bom: v?.at ? { label: versionLabel(v), at: v.at.toISOString() } : null,
  };
}
