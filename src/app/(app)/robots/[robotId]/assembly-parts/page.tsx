import { inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { isProject } from "@/config/robotKinds";
import { AssemblyParts } from "@/components/assembly/AssemblyParts";
import { requireMember } from "@/lib/auth";
import { listInventoryNames } from "@/lib/data/inventory";
import { listRobotParts } from "@/lib/data/parts";
import { getRobot } from "@/lib/data/robots";
import { isUuid } from "@/lib/uuid";

// The robot's Assembly parts (Harel, 2026-12-13): every part a member sent to assembly (Send to
// assembly on a system page or in the part window), by system and then by sub-assembly from the
// part number (1690-26-421-01 → "42", lib/assembly/groups.ts), each counted into the robot here.
// The dashboard's Assembly box opens it in the Assembly and Playing phases.
export default async function AssemblyPartsPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  const member = await requireMember();
  const [data, parts, inventory] = await Promise.all([getRobot(robotId), listRobotParts(robotId), listInventoryNames()]);
  if (!data) notFound();
  const systemIds = data.systems.map((s) => s.id);
  const subs = systemIds.length ? await db.select().from(schema.assemblySubs).where(inArray(schema.assemblySubs.systemId, systemIds)) : [];
  const subNames = Object.fromEntries(subs.map((s) => [`${s.systemId}:${s.code}`, s.name]));
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/robots/${robotId}`} className="text-sm text-subtle hover:text-fg">
          {data.robot.name}
        </Link>
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h1 className="display text-3xl text-accent">Assembly</h1>
          <Link href={`/robots/${robotId}/assembly`} className="text-sm text-subtle hover:text-fg">
            Assembly guides →
          </Link>
        </div>
      </div>
      <AssemblyParts
        robotId={robotId}
        parts={parts.filter((p) => p.assemblySentAt && !p.spareOf)}
        systems={data.systems.map((s) => ({ id: s.id, name: s.name }))}
        subNames={subNames}
        flat={isProject(data.robot.kind)}
        inventory={inventory}
        isAdmin={member.isAdmin}
      />
    </div>
  );
}
