import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { listInventoryNames } from "@/lib/data/inventory";

// Every inventory item's id and name, for the Pit page's Name field: read when a line's window opens,
// not with every render of the page.
export async function GET() {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  return NextResponse.json(await listInventoryNames());
}
