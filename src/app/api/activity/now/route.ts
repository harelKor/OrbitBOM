import { NextResponse } from "next/server";
import { ownerOrNull } from "@/lib/owner";
import { appBoard, inAppNow } from "@/lib/presence/app";

// Who is in the app right now, tab by tab: the owner's Activity page asks every few seconds.
export async function GET() {
  const owner = await ownerOrNull();
  if (!owner) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ now: Date.now(), tabs: inAppNow(appBoard(), owner.id, Date.now()) }, { headers: { "Cache-Control": "no-store" } });
}
