import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { COTS_ARRIVED, COTS_IN_ROUTE } from "@/config/cots";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { groupSameCots, orderAmount, orderTitle } from "@/lib/cots";
import { listCotsParts, type CotsPart } from "@/lib/data/parts";
import type { ArrivalLine } from "@/lib/inventory/unpack";
import { orderStatus } from "@/lib/status";
import { isUuid } from "@/lib/uuid";

const headers = { "Cache-Control": "no-store" };

// What is on its way, for Unpack (Harel, 2026-12-31): every In Route or Arrived order line, the soonest
// delivery first, also the ones with no inventory item yet (arriving makes them one). A GET, so it never
// waits behind a save. `?part=<id>`: the item a part's arrival went to, and its place.
export async function GET(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const part = new URL(request.url).searchParams.get("part");
  if (part !== null) {
    if (!isUuid(part)) return NextResponse.json({ error: "Unknown part." }, { status: 400 });
    const { parts, inventoryItems } = schema;
    const [item] = await db.select({ itemId: inventoryItems.id, locationId: inventoryItems.locationId }).from(parts).innerJoin(inventoryItems, eq(inventoryItems.id, parts.inventoryItemId)).where(and(eq(parts.id, part), eq(parts.classification, "cots")));
    return NextResponse.json({ item: item ?? null }, { headers });
  }
  const { parts } = await listCotsParts();
  const coming = parts
    .filter((p) => [COTS_IN_ROUTE, COTS_ARRIVED].includes(orderStatus(p)) && (orderAmount(p) > 0 || p.orderQty === 0))
    // Of one item, the parts still in CAD are filled first.
    .sort((a, b) => Number(!!a.removedFromCadAt) - Number(!!b.removedFromCadAt) || (a.cotsDeliveryDate ?? "9").localeCompare(b.cotsDeliveryDate ?? "9") || new Date(a.lastModifiedAt).getTime() - new Date(b.lastModifiedAt).getTime());
  // A part bought as its Process 1 is linked to its material, and what comes isn't that: it goes by itself.
  const itemOf = (p: CotsPart) => (p.classification === "cots" ? (p.shelf?.itemId ?? p.inventoryItemId ?? null) : null);
  const keys = new Map<string, string>();
  for (const same of groupSameCots(coming.filter((p) => !itemOf(p)))) for (const p of same) keys.set(p.id, `part:${same[0].id}`);
  const lines = coming.map((p): ArrivalLine => ({
    partId: p.id,
    key: itemOf(p) ?? keys.get(p.id)!,
    itemId: itemOf(p),
    title: orderTitle(p),
    thumbUrl: (!p.isManual && p.thumbUrl) || p.shelf?.thumbUrl || null,
    robot: p.robotName ?? null,
    system: p.systemName || null,
    amount: orderAmount(p),
    ...(p.removedFromCadAt && { removed: true }),
  }));
  return NextResponse.json({ lines }, { headers });
}
