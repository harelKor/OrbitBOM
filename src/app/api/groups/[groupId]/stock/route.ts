import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { stockWindow } from "@/lib/fab/batchStock";
import { isUuid } from "@/lib/uuid";

// What the "Take the sheet?" and "Keep the offcut?" windows need: the shelf's pieces of the batch's
// material and its parts' sizes (src/lib/fab/batchStock.ts). The browser lays them out. No Onshape calls.
export async function GET(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { groupId } = await params;
  const data = isUuid(groupId) ? await stockWindow(groupId) : null;
  return data ? NextResponse.json(data) : NextResponse.json({ error: "These parts aren't linked to a raw stock item." }, { status: 404 });
}
