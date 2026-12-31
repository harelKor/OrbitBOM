import { NextResponse } from "next/server";
import { ownerOrNull } from "@/lib/owner";
import { appBoard, follow } from "@/lib/presence/app";

// Where the followed tab is now (page, part window, 3D view): the owner's Follow bar asks every
// 1.5 s, and asking keeps the follow on, so that tab beats fast and sends its view.
export async function GET(request: Request) {
  const owner = await ownerOrNull();
  if (!owner) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const tab = new URL(request.url).searchParams.get("tab") ?? "";
  const at = follow(appBoard(), tab, Date.now());
  return NextResponse.json({ at }, { headers: { "Cache-Control": "no-store" } });
}
