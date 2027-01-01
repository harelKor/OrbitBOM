import { eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { can } from "@/components/shell/mode";
import { Wiring } from "@/components/wiring/Wiring";
import { db } from "@/db";
import { robots } from "@/db/schema";
import { loadWiring, weighedCad } from "@/lib/data/wiring";
import { getMode } from "@/lib/mode";
import { requireProjectMember } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Wiring · OrbitParts" };

// A robot's wiring (plan/robot-wiring.md): made whole by a session with Claude, shown here to wire the robot
// from. Database only; the 3D reads its files itself.
export default async function WiringRoute({ params, searchParams }: { params: Promise<{ robotId: string }>; searchParams: Promise<{ v?: string | string[] }> }) {
  const [{ robotId }, { v }] = await Promise.all([params, searchParams]);
  if (!isUuid(robotId)) notFound();
  const [member, mode] = await Promise.all([requireProjectMember(robotId), getMode()]);
  const admin = can(mode, "manage");
  const [[robot], page, weighed] = await Promise.all([db.select({ name: robots.name }).from(robots).where(eq(robots.id, robotId)), loadWiring(robotId, { admin, pick: typeof v === "string" ? v : null }), weighedCad(robotId)]);
  if (!robot) notFound();
  if (!page)
    return (
      <div className="space-y-5">
        <div>
          <Link href={`/robots/${robotId}`} translate="no" className="text-sm text-subtle hover:text-fg">
            {robot.name}
          </Link>
          <h1 className="display text-3xl text-accent">Wiring</h1>
        </div>
        <p className="text-sm text-muted">This robot has no wiring yet. It&apos;s made with Claude once the CAD is finished.</p>
      </div>
    );
  return (
    <Wiring
      key={page.version.id}
      robotId={robotId}
      robotName={robot.name}
      page={page}
      source={{ lines: `/api/robots/${robotId}/wiring/${page.version.id}`, id: page.version.id }}
      robot={weighed}
      can={{ tick: can(mode, "work"), weigh: can(mode, "check"), manage: admin }}
      me={member.name}
    />
  );
}
