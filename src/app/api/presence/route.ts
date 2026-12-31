import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema } from "@/db";
import { getMember } from "@/lib/auth";
import { afterResponse } from "@/lib/later";
import { isOwner } from "@/lib/owner";
import { appBoard, beat, deviceOf, readBeat } from "@/lib/presence/app";

const SAVE_EVERY_MS = 60_000; // a visit's last_at is written at most this often

// A tab's beat: where it is (Harel, 2026-12-31). Every member's open tab sends one every 15 s while
// on screen; the answer says whether to beat faster and send the 3D view. A new page starts a row in
// member_visits, written after the answer. The owner's own tabs are left out of all of it.
export async function POST(request: Request) {
  const member = await getMember();
  if (!member) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (isOwner(member)) return NextResponse.json({ followed: false });
  const b = readBeat(await request.json().catch(() => null));
  if (!b) return NextResponse.json({ error: "Not a beat." }, { status: 400 });
  const now = Date.now();
  const device = deviceOf(request.headers.get("user-agent"));
  const before = appBoard().get(b.tab);
  const lastVisit = before?.memberId === member.id ? before.visitId : null;
  const r = beat(appBoard(), { memberId: member.id, name: member.name, avatar: member.avatarUrl, device }, b, now);
  const t = r.tab;
  if (t && !b.gone) {
    if (r.newVisit) {
      t.visitSavedAt = now;
      void afterResponse(async () => {
        // The page they left ends now.
        if (lastVisit) await db.update(schema.memberVisits).set({ lastAt: new Date(now) }).where(eq(schema.memberVisits.id, lastVisit));
        const [row] = await db
          .insert(schema.memberVisits)
          .values({ memberId: member.id, tab: b.tab, path: b.path.slice(0, 500), device, opened: r.opened, startedAt: new Date(now), lastAt: new Date(now) })
          .returning({ id: schema.memberVisits.id });
        t.visitId = row?.id ?? null;
      });
    } else if (t.visitId && now - t.visitSavedAt > SAVE_EVERY_MS) {
      t.visitSavedAt = now;
      const visitId = t.visitId;
      void afterResponse(() => db.update(schema.memberVisits).set({ lastAt: new Date(now) }).where(eq(schema.memberVisits.id, visitId)));
    }
  } else if (t?.visitId) {
    const visitId = t.visitId;
    void afterResponse(() => db.update(schema.memberVisits).set({ lastAt: new Date(now) }).where(eq(schema.memberVisits.id, visitId)));
  }
  return NextResponse.json({ followed: r.followed }, { headers: { "Cache-Control": "no-store" } });
}
