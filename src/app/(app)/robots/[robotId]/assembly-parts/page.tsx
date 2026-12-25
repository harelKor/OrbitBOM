import { inArray } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { isProject } from "@/config/robotKinds";
import { AssemblyParts } from "@/components/assembly/AssemblyParts";
import { requireProjectMember } from "@/lib/projectAccess";
import { listInventoryNames } from "@/lib/data/inventory";
import { itemKey } from "@/lib/assembly/copies";
import { assemblyKey } from "@/lib/data/assembly";
import { listRobotParts } from "@/lib/data/parts";
import { getRobot } from "@/lib/data/robots";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Assembly parts · OrbitParts" };

// The robot's Assembly parts (Harel, 2026-12-13): every part a member sent to assembly (Send to
// assembly on a system page or in the part window), by system and then by the sub-assembly the
// team put it in on the Assembly page (Harel, 2026-12-20), each counted into the robot here.
// The dashboard's Assembly box opens it in the Assembly and Playing phases.
export default async function AssemblyPartsPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  const member = await requireProjectMember(robotId);
  const [data, parts, inventory] = await Promise.all([getRobot(robotId), listRobotParts(robotId), listInventoryNames()]);
  if (!data) notFound();
  const systemIds = data.systems.map((s) => s.id);
  const [subs, members] = systemIds.length
    ? await Promise.all([
        db.select().from(schema.assemblySubs).where(inArray(schema.assemblySubs.systemId, systemIds)),
        db.select().from(schema.assemblySubParts).where(inArray(schema.assemblySubParts.systemId, systemIds)),
      ])
    : [[], []];
  const subByCode = new Map(subs.map((s) => [`${s.systemId}|${s.code}`, s]));
  // A part in whole wins; a part with only single copies in sub-assemblies goes with its first.
  const codeOf = new Map<string, string>();
  for (const m of members) {
    const at = `${m.systemId}|${itemKey(m.partKey)}`;
    if (m.partKey === itemKey(m.partKey) || !codeOf.has(at)) codeOf.set(at, m.code);
  }
  // Each sent part's sub-assembly: its code, name and place in the team's order.
  const subOf: Record<string, { code: string; name: string; position: number }> = {};
  for (const p of parts) {
    if (!p.systemId) continue;
    const code = codeOf.get(`${p.systemId}|${assemblyKey({ id: p.id, did: p.sourceDid, eid: p.sourceEid, pid: p.onshapePartId })}`);
    const sub = code ? subByCode.get(`${p.systemId}|${code}`) : undefined;
    if (sub) subOf[p.id] = { code: sub.code, name: sub.name, position: sub.position };
  }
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
        subOf={subOf}
        flat={isProject(data.robot.kind)}
        inventory={inventory}
        isAdmin={member.isAdmin}
      />
    </div>
  );
}
