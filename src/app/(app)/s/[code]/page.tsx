import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ScannedItem, ScannedPart, ScanProblem } from "@/components/stickers/ScannedPart";
import { requireMember } from "@/lib/auth";
import { getPart } from "@/lib/data/parts";
import { isStickerCode } from "@/lib/stickers/code";
import { fabNow, qaFailNow } from "@/lib/stickers/fabNow";
import { scanSticker } from "@/lib/stickers/stickers";

export const metadata: Metadata = { title: "Sticker · OrbitParts" };

// What a sticker's QR code opens (plan/part-stickers.md), from a phone's camera or Inventory's Scan. Any
// member may look. An item's opens its window; a part's says whether it's still the right version.
// Never kept for offline (public/sw.js): an old copy could say "Right version" wrongly.
export default async function StickerPage({ params }: { params: Promise<{ code: string }> }) {
  const member = await requireMember();
  const code = (await params).code.toUpperCase();
  const scanned = isStickerCode(code) ? await scanSticker(code) : null;
  if (!scanned) return <ScanProblem title="Unknown sticker" text="No sticker has this code. If it was just printed, scan it again." />;
  if (scanned.kind === "item") {
    return scanned.gone ? <ScanProblem title="Not in the inventory any more" text="This item was deleted." name={scanned.name} /> : <ScannedItem itemId={scanned.itemId} name={scanned.name} />;
  }
  // A drawer's: what's kept there, on Inventory.
  if (scanned.kind === "place") {
    if (scanned.gone) return <ScanProblem title="Not on the shop map any more" text="This place was deleted." name={scanned.name} />;
    redirect(`/inventory?loc=${scanned.placeId}`);
  }
  const found = await getPart(scanned.partId);
  const [fab, qaFail] = found ? await Promise.all([fabNow(found.part), qaFailNow(found.part)]) : [null, null];
  return <ScannedPart scanned={scanned} part={found?.part ?? null} robotId={found?.robotId ?? null} me={member.name} fab={fab} qaFail={qaFail} />;
}
