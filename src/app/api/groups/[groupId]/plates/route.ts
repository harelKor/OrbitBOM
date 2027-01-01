import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { printBatch } from "@/lib/fab/printBatch";
import { isUuid } from "@/lib/uuid";

// A 3D Printing batch's parts and amounts, for its plates window. No files and no Onshape calls: the window
// reads each part's STL through /api/parts/<id>/export, which keeps it.
export async function GET(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { groupId } = await params;
  const batch = isUuid(groupId) ? await printBatch(groupId) : null;
  return batch ? NextResponse.json(batch) : NextResponse.json({ error: "Unknown pack." }, { status: 404 });
}
