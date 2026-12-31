import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { listComments } from "@/lib/data/cadReview";
import { myAccess } from "@/lib/projectAccess";
import { listDesignReviews } from "@/lib/reviews/designReviews";
import { commentsWord } from "@/lib/reviews/word";
import { isUuid } from "@/lib/uuid";

// The robot's comments and Design Reviews for the CAD page (Wave 4, Harel 2026-12-31): a comment saved
// no longer draws the whole page again for everyone; the page asks here instead
// (components/review/liveComments.ts). `have`: the word the page has; while it's the same, nothing
// but the word is read or sent.
export async function GET(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  if (!(await getMember())) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return NextResponse.json({ error: "Unknown robot." }, { status: 404 });
  // Before the comments: one written while they're read then shows as a new word next time.
  const word = await commentsWord(robotId);
  const headers = { "Cache-Control": "no-store" };
  if (new URL(request.url).searchParams.get("have") === word) return NextResponse.json({ word }, { headers });
  const [comments, designReviews] = await Promise.all([listComments({ robotId }), listDesignReviews(robotId)]);
  return NextResponse.json({ word, comments, designReviews }, { headers });
}
