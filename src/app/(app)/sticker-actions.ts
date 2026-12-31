"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireMember } from "@/lib/auth";
import { checkCapability } from "@/lib/mode";
import { isStickerCode } from "@/lib/stickers/code";
import { draftItemSticker, draftPartStickers, draftPlaceSticker, itemSticker, markPrinted, partStickers, placeSticker, scanSticker, type StickerDraft } from "@/lib/stickers/stickers";
import { isUuid } from "@/lib/uuid";

// Printing stickers (plan/part-stickers.md) is any team's work; scanning one is any member's
// (/s/<code>).

const MAX_PARTS = 300; // a big batch
const MAX_COPIES = 99;
const Copies = z.array(z.object({ code: z.string().refine(isStickerCode), copies: z.number().int().min(1).max(MAX_COPIES) })).max(MAX_PARTS);

const idList = (ids: string) => ids.split(",").filter(isUuid).slice(0, MAX_PARTS);

// The print window's preview, a GET read (lib/readList.ts), so ids come as one text. No code is made yet.
export async function stickerDrafts(kind: string, ids: string): Promise<StickerDraft[]> {
  await requireMember();
  const list = idList(ids);
  if (!list.length) return [];
  return kind === "item" ? draftItemSticker(list[0]) : kind === "place" ? draftPlaceSticker(list[0]) : draftPartStickers(list);
}

// What a code of ours is on, for Scan, which shows it without leaving the page (a GET read). Null: no
// such sticker; "gone": deleted since.
// A part's: its id and, for a spare copy, the part it's a spare of (the Pit's Scan ticks either).
export async function readSticker(code: string): Promise<{ kind: "part"; partIds: string[] } | { kind: "gone" } | { kind: "item" | "place"; id: string; name: string } | null> {
  await requireMember();
  const s = isStickerCode(code) ? await scanSticker(code) : null;
  if (!s) return null;
  if (s.kind === "part") {
    const [row] = await db.select({ spareOf: schema.parts.spareOf }).from(schema.parts).where(eq(schema.parts.id, s.partId));
    return { kind: "part", partIds: row?.spareOf ? [s.partId, row.spareOf] : [s.partId] };
  }
  if (s.gone) return { kind: "gone" };
  return s.kind === "item" ? { kind: "item", id: s.itemId, name: s.name } : { kind: "place", id: s.placeId, name: s.name };
}

// The same stickers with their codes, made at Print.
export async function makeStickers(kind: "part" | "item" | "place", ids: string[]): Promise<{ stickers?: StickerDraft[]; error?: string }> {
  const { error } = await checkCapability("work");
  if (error !== undefined) return { error };
  const list = Array.isArray(ids) ? idList(ids.join(",")) : [];
  const made = !list.length ? [] : kind === "item" ? await itemSticker(list[0]) : kind === "place" ? await placeSticker(list[0]) : await partStickers(list);
  return made.length ? { stickers: made } : { error: "Nothing to print: only released parts get a sticker." };
}

export async function stickersPrinted(printed: unknown): Promise<{ error?: string }> {
  const { member, error } = await checkCapability("work");
  if (error !== undefined) return { error };
  const list = Copies.safeParse(printed);
  if (!list.success) return { error: "Unknown stickers." };
  await markPrinted(list.data, member.id);
  return {};
}
