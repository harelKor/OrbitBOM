import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { listInventory, shelfForPage } from "@/lib/data/inventory";

// The shelf for the Scan beside the search, which opens on pages that don't have it. Raw stock isn't held up
// to a camera, so it stays out.
export async function GET() {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { items, categories, locations } = shelfForPage(await listInventory());
  return NextResponse.json({ items: items.filter((i) => !i.sheet), categories, locations });
}
