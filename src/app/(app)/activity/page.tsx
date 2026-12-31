import { Suspense } from "react";
import { db, schema } from "@/db";
import { Filters } from "@/components/activity/Filters";
import { NowSection } from "@/components/activity/NowSection";
import { MemberDay, SideColumn } from "@/components/activity/Side";
import { Timeline, type Row, type Who } from "@/components/activity/Timeline";
import { dayStart, todayIn } from "@/lib/activity/pages";
import { AREA_LABEL, AREAS, loadActivity, loadSide, loadVisits, type Area } from "@/lib/data/activity";
import { TEAM_ZONE } from "@/lib/dates";
import { requireOwner } from "@/lib/owner";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Activity · OrbitParts" };

// The owner's page (Harel, 2026-12-31): who is in the app now (with Follow), everything members did
// on a day, one member's day, and what the app saw. Anyone else gets "not found".
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ day?: string; member?: string; area?: string }> }) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const today = todayIn(TEAM_ZONE);
  const day = sp.day && /^\d{4}-\d{2}-\d{2}$/.test(sp.day) && sp.day <= today ? sp.day : today;
  const from = dayStart(day, TEAM_ZONE);
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  const to = dayStart(next.toISOString().slice(0, 10), TEAM_ZONE);
  const memberId = sp.member && isUuid(sp.member) ? sp.member : null;
  const area = (AREAS as readonly string[]).includes(sp.area ?? "") ? (sp.area as Area) : null;

  const [rows, side, visits, members, systems] = await Promise.all([
    loadActivity({ from, to, memberId, area, limit: 600 }),
    loadSide(from, to, memberId),
    memberId ? loadVisits(memberId, from, to) : Promise.resolve([]),
    db.select({ id: schema.members.id, name: schema.members.name, avatar: schema.members.avatarUrl }).from(schema.members),
    db.select({ id: schema.systems.id, name: schema.systems.name }).from(schema.systems),
  ]);
  const who: Record<string, Who> = Object.fromEntries(members.map((m) => [m.id, { name: m.name, avatar: m.avatar }]));
  const systemNames = Object.fromEntries(systems.map((s) => [s.id, s.name]));
  const list: Row[] = rows.map((r) => ({ ...r, at: r.at.toISOString(), startedAt: r.startedAt?.toISOString() ?? null, areaLabel: AREA_LABEL[r.area] }));
  const areaCounts = AREAS.map((a) => ({ label: AREA_LABEL[a], n: rows.filter((r) => r.area === a).length })).filter((a) => a.n);
  const memberHref = (id: string) => `/activity?${new URLSearchParams({ ...(day !== today && { day }), member: id })}`;

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-3 sm:p-5">
      <h1 className="text-xl font-semibold">Activity</h1>
      <Suspense>
        <NowSection systems={systemNames} />
      </Suspense>
      <Suspense>
        <Filters
          day={day}
          today={today}
          members={members.filter((m) => m.id !== owner.id).sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ id: m.id, label: m.name }))}
          areas={AREAS.map((a) => ({ id: a, label: AREA_LABEL[a] }))}
        />
      </Suspense>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-4">
          {memberId && <MemberDay name={who[memberId]?.name ?? "Someone"} visits={visits} systems={systemNames} areas={areaCounts} />}
          <Timeline rows={list} who={who} systems={systemNames} full={day !== today} />
        </div>
        <SideColumn side={side} who={who} memberHref={memberHref} />
      </div>
    </div>
  );
}
