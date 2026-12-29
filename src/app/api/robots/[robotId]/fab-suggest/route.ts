import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { fabSuggestData } from "@/lib/data/fabSuggest";
import { myAccess } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

// What Shop Fab's Suggest batches window reads when it opens (lib/data/fabSuggest.ts).
export async function GET(_request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json(await fabSuggestData(robotId));
}
