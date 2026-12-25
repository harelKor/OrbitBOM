import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { PitView } from "@/components/pit/PitView";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { requireMember } from "@/lib/auth";
import { listPitEvents, listPitLines, spareNeeds } from "@/lib/data/pit";
import { robotFor } from "@/lib/pit/view";
import { listMyRobots, requireProjectMember } from "@/lib/projectAccess";

// The Pit page (plan/pit-page.md, Harel 2026-12-24): what's packed for a competition, one list per
// event. Without an event in the address: the newest open one.
export async function PitScreen({ eventId }: { eventId?: string }) {
  const member = await requireMember();
  const [all, robots, needs, jar] = await Promise.all([listPitEvents(), listMyRobots(), spareNeeds(), cookies()]);
  const closed = new Set(robots.filter((r) => r.locked).map((r) => r.id));
  const events = all.filter((e) => !e.robotId || !closed.has(e.robotId));
  const event = eventId ? all.find((e) => e.id === eventId) : (events[0] ?? null);
  if (event === undefined) notFound();
  if (event?.robotId) await requireProjectMember(event.robotId);
  const lines = event ? await listPitLines(event) : [];
  const choices = robots.filter((r) => !r.locked && r.folder !== "old").map((r) => ({ id: r.id, name: r.name, spares: r.kind === "robot_a", needs: needs.get(r.id) ?? 0 }));
  // Another event is another page: its filters and open windows don't carry over.
  return <PitView key={event?.id ?? "none"} events={events} event={event} lines={lines} robots={choices} suggested={robotFor(choices, jar.get(ROBOT_COOKIE)?.value ?? null)} me={member.name} />;
}
