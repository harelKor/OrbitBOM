import { notFound } from "next/navigation";
import { RawStockPlanner } from "@/components/rawStock/RawStockPlanner";
import { RobotsSwitch } from "@/components/rawStock/RobotsSwitch";
import { can } from "@/components/shell/mode";
import { listMyRobots, requireProjectMember } from "@/lib/projectAccess";
import { robotInventory } from "@/lib/data/inventory";
import { robotRawStock } from "@/lib/data/rawStock";
import { getRobot } from "@/lib/data/robots";
import { getMode } from "@/lib/mode";
import { pairOf } from "@/lib/robotPair";
import { isUuid } from "@/lib/uuid";
import { RobotInventory } from "../RobotInventory";

export const metadata = { title: "Robot inventory · OrbitParts" };

// The robot's inventory: what its parts draw from the shelf every active robot shares, and the
// raw stock its plate and tube parts still take, less the shelf's and what's on order (Harel,
// 2026-11-07 / 2026-12-24). `?robots=both`: a season's Robot A and Robot B together.
export default async function RobotInventoryPage({ params, searchParams }: { params: Promise<{ robotId: string }>; searchParams: Promise<{ robots?: string }> }) {
  const [{ robotId }, { robots }] = await Promise.all([params, searchParams]);
  if (!isUuid(robotId)) notFound();
  await requireProjectMember(robotId);
  const pair = pairOf(await listMyRobots(), robotId);
  const both = robots === "both" ? pair : null;
  const robotIds = both?.ids ?? [robotId];
  const [data, items, raw, mode] = await Promise.all([
    getRobot(robotId),
    robotInventory(robotIds),
    robotRawStock({ robotIds, sizesOf: robotId, standIns: both?.standIns }),
    getMode(),
  ]);
  if (!data) notFound();
  const standIns = both?.standIns.length ?? 0;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div translate={both ? undefined : "no"} className="text-xs font-semibold tracking-wide text-subtle uppercase">{both ? "Both robots" : data.robot.name}</div>
          <h1 className="display text-3xl text-accent">Robot inventory</h1>
        </div>
        {pair && <RobotsSwitch robotId={robotId} both={!!both} />}
      </div>
      {/* Open at first; its header folds it away (Harel, 2026-11-07). */}
      <details open className="group/raw space-y-3">
        <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-2 select-none [&::-webkit-details-marker]:hidden">
          <span className="text-lg text-muted transition-transform duration-150 group-open/raw:rotate-90">›</span>
          <h2 className="text-lg font-semibold">Raw stock</h2>
          <span className="font-mono text-sm text-subtle tabular-nums">{raw.groups.length}</span>
        </summary>
        {standIns > 0 && (
          <p className="text-sm text-muted">
            {standIns === 1 ? "Robot A doesn't have 1 of Robot B's systems yet, so its raw stock is counted twice." : `Robot A doesn't have ${standIns} of Robot B's systems yet, so their raw stock is counted twice.`}
          </p>
        )}
        <RawStockPlanner key={robotIds.join()} robotId={robotId} withId={robotIds.find((id) => id !== robotId)} groups={raw.groups} uncounted={raw.uncounted} canEdit={can(mode, "work")} />
      </details>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Items</h2>
        <RobotInventory robotIds={robotIds} items={items} />
      </section>
    </div>
  );
}
