import { NextResponse } from "next/server";
import { COTS_ARRIVED, COTS_IN_ROUTE } from "@/config/cots";
import { getMember } from "@/lib/auth";
import { partTitle } from "@/components/bom/types";
import { orderAmount } from "@/lib/cots";
import { listCotsParts } from "@/lib/data/parts";
import { orderStatus } from "@/lib/status";

// What is on its way, for Scan's Unpack (Harel, 2026-12-31): every In Route or Arrived order line with
// its item, the soonest delivery first, read once when Unpack opens. A GET, so it never waits behind a save.
export type ArrivalLine = { partId: string; itemId: string; title: string; robot: string | null; system: string | null; amount: number };

export async function GET() {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { parts } = await listCotsParts();
  const lines: ArrivalLine[] = parts
    .filter((p) => [COTS_IN_ROUTE, COTS_ARRIVED].includes(orderStatus(p)) && (p.shelf?.itemId ?? p.inventoryItemId))
    .sort((a, b) => (a.cotsDeliveryDate ?? "9").localeCompare(b.cotsDeliveryDate ?? "9") || new Date(a.lastModifiedAt).getTime() - new Date(b.lastModifiedAt).getTime())
    .map((p) => ({ partId: p.id, itemId: (p.shelf?.itemId ?? p.inventoryItemId)!, title: partTitle(p), robot: p.robotName ?? null, system: p.systemName || null, amount: orderAmount(p) }))
    .filter((l) => l.amount > 0);
  return NextResponse.json({ lines }, { headers: { "Cache-Control": "no-store" } });
}
