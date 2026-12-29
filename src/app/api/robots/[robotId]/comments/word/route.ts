import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { myAccess } from "@/lib/projectAccess";
import { commentsWord } from "@/lib/reviews/word";
import { isUuid } from "@/lib/uuid";

// Changes when this robot's comments do: a Design Review being presented asks for it
// (components/review/useOthersComments.ts) and reads the page again only when it moved.
export async function GET(_request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  return NextResponse.json({ word: await commentsWord(robotId) });
}
