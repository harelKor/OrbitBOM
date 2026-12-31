import { NextResponse } from "next/server";
import { getMember } from "@/lib/auth";
import { isOwner } from "@/lib/owner";
import { myAccess } from "@/lib/projectAccess";
import { beHere, presenceBoard, seen } from "@/lib/reviews/presence";
import { isUuid } from "@/lib/uuid";

// Who else is on this robot's CAD page (Wave 4, Harel 2026-12-31). Asked every few seconds by the page
// (components/review/Presence.tsx): the asking counts as being there. Server memory only, no database
// beyond the sign-in. `?p=1`: this member is presenting. POST: the presenter's view, for followers.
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
  const board = presenceBoard();
  const now = Date.now();
  // The owner following a member looks without being listed (Harel, 2026-12-31).
  if (!(query.get("quiet") === "1" && isOwner(w.member))) beHere(board, w.robotId, { id: w.member.id, name: w.member.name, avatar: w.member.avatarUrl, presenting }, now);
  return NextResponse.json(seen(board, w.robotId, w.member.id, now), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ robotId: string }> }) {
  const w = await who(params);
  if ("error" in w) return w.error;
  const body = (await request.json().catch(() => null)) as { view?: unknown; kind?: unknown } | null;
  if (typeof body?.view !== "string" || !/^[A-Za-z0-9_-]{1,8000}$/.test(body.view) || (body.kind !== "final" && body.kind !== "basepart"))
    return NextResponse.json({ error: "Not a view." }, { status: 400 });
  beHere(presenceBoard(), w.robotId, { id: w.member.id, name: w.member.name, avatar: w.member.avatarUrl, presenting: true }, Date.now(), { view: body.view, kind: body.kind });
  return NextResponse.json({ ok: true });
}
