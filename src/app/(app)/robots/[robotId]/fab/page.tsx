import { notFound } from "next/navigation";
import { areaOfMachine } from "@/config/machines";
import { FabView } from "@/components/fab/FabView";
import { MarkSeen } from "@/components/shell/Arrivals";
import { requireProjectMember } from "@/lib/projectAccess";
import { getSeenAt } from "@/lib/data/seen";
import { listRobotGroups } from "@/lib/data/groups";
import { listInventoryNames } from "@/lib/data/inventory";
import { listMemberNames, listRobotParts } from "@/lib/data/parts";
import { getRobot } from "@/lib/data/robots";
import { isUuid } from "@/lib/uuid";
import { listFabUpdateNotices } from "@/lib/versions/fabUpdates";
import { assemblyNeed } from "@/lib/data/assemblyNeed";
import { batchNeed } from "@/lib/fab";
import { batchStockInfos } from "@/lib/fab/batchStock";
import { withQaFails } from "@/lib/qa/qa";

export const metadata = { title: "Shop Fab · OrbitParts" };

// Fab batches are part groups with a machine; groups named "FAB n" come from before batches had one.
// A factory's or team printer's packs are on Factory Fab or 3D Printing instead.
const isFabBatch = (g: { name: string; machine: string | null }) => (!!g.machine && !areaOfMachine(g.machine)) || /^FAB \d+$/.test(g.name);

// To Fab: the shop's queue per machine, with fab batches (stored as the robot's part groups).
export default async function FabPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  // One round of queries in parallel; the machine filter (?machine=) runs on the client, so
  // switching machines doesn't come back here.
  const member = await requireProjectMember(robotId);
  // The new parts glow: when this member last opened Shop Fab, from before this visit.
  const seenPage = `fab:${robotId}`;
  const [data, parts, batches, inventory, memberNames, seenAt, updates] = await Promise.all([
    getRobot(robotId),
    listRobotParts(robotId),
    listRobotGroups(robotId),
    listInventoryNames(),
    listMemberNames(),
    getSeenAt(member.id, seenPage),
    listFabUpdateNotices(robotId, member.id),
  ]);
  if (!data) notFound();
  const fabBatches = batches.filter(isFabBatch);
  // Parts being made again carry the failed QA that sent them back (Harel, 2026-12-22).
  const [shown, stock, blocking] = await Promise.all([withQaFails(parts), batchStockInfos(fabBatches.filter((b) => b.machine).map((b) => b.id)), assemblyNeed(robotId)]);
  const inBatch = (id: string) => parts.filter((p) => p.groups.some((g) => g.id === id)).map((p) => p.id);

  return (
    <div className="space-y-5">
      <MarkSeen page={seenPage} />
      <FabView
        parts={shown}
        batches={fabBatches.map(({ id, name, machine, madeBy, priority, gcode, onshapeLayoutUrl, onshapeLayoutOld, createdAt }) => ({ id, name, machine, madeBy, priority, gcode, onshapeLayoutUrl, onshapeLayoutOld, stock: stock.get(id) ?? null, need: batchNeed(inBatch(id), blocking), createdAt: createdAt.toISOString() }))}
        needs={Object.fromEntries(blocking)}
        me={member.name}
        myMachines={member.machines}
        memberNames={memberNames.names}
        buildNames={memberNames.build}
        robotId={data.robot.id}
        robotName={data.robot.name}
        inventory={inventory}
        isAdmin={member.isAdmin}
        seenAt={seenAt}
        updates={updates}
      />
    </div>
  );
}
