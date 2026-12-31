import { NextResponse } from "next/server";
import { MAX_VIEW_TEXT } from "@/components/viewer/viewState";
import { getMember } from "@/lib/auth";
import { isOwner } from "@/lib/owner";
import { myAccess } from "@/lib/projectAccess";
import { beHere, presenceBoard, seen } from "@/lib/reviews/presence";
import { isUuid } from "@/lib/uuid";

// Who else is on this robot's CAD page (Wave 4, Harel 2026-12-31). Asked every few seconds by the page
// (components/review/Presence.tsx): the asking counts as being there. Server memory only, no database
// beyond the sign-in. `?p=1`: this page is presenting. `?t=`: which page it is (a member may have two).
// `?have=`: the view it already has, or "-" when it isn't following. POST: the presenter's view.
const tabOf = (t: unknown) => (typeof t === "string" && /^[a-z0-9]{1,40}$/.test(t) ? t : "");
async function who(params: Promise<{ robotId: string }>) {
  const member = await getMember();
  if (!member) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  const { robotId } = await params;
  const mine = await myAccess(); // null: every project is open
  if (!isUuid(robotId) || (mine && !mine.open.has(robotId))) return { error: NextResponse.json({ error: "Unknown robot." }, { status: 404 }) };
  return { member, robotId };
}

export async function GET(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  const w = await who(params);
  if ("error" in w) return w.error;
  const query = new URL(request.url).searchParams;
  const presenting = query.get("p") === "1";
  const have = query.get("have");
  const board = presenceBoard();
  const now = Date.now();
  // The owner following a member looks without being listed (Harel, 2026-12-31).
  if (!(query.get("quiet") === "1" && isOwner(w.member))) beHere(board, w.robotId, { id: w.member.id, tab: tabOf(query.get("t")), name: w.member.name, avatar: w.member.avatarUrl, presenting }, now);
  return NextResponse.json(seen(board, w.robotId, w.member.id, now, have === "-" ? "-" : have ? Number(have) : null), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  const w = await who(params);
  if ("error" in w) return w.error;
  const body = (await request.json().catch(() => null)) as { view?: unknown; kind?: unknown; tab?: unknown } | null;
  if (typeof body?.view !== "string" || body.view.length > MAX_VIEW_TEXT || !/^[A-Za-z0-9_-]+$/.test(body.view) || (body.kind !== "final" && body.kind !== "basepart"))
    return NextResponse.json({ error: "Not a view." }, { status: 400 });
  beHere(presenceBoard(), w.robotId, { id: w.member.id, tab: tabOf(body.tab), name: w.member.name, avatar: w.member.avatarUrl, presenting: true }, Date.now(), { view: body.view, kind: body.kind });
  return NextResponse.json({ ok: true });
}
