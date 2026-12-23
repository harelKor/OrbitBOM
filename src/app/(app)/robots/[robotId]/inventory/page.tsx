import { notFound } from "next/navigation";
import { RawStockPlanner } from "@/components/rawStock/RawStockPlanner";
import { can } from "@/components/shell/mode";
import { requireProjectMember } from "@/lib/projectAccess";
import { robotInventory } from "@/lib/data/inventory";
import { robotRawStock } from "@/lib/data/rawStock";
import { getRobot } from "@/lib/data/robots";
import { getMode } from "@/lib/mode";
import { isUuid } from "@/lib/uuid";
import { RobotInventory } from "../RobotInventory";

// The robot's inventory: what its parts draw from the shelf every active robot shares, and the
// raw stock its plate and tube parts take, laid out on stock pieces (Harel, 2026-11-07).
export default async function RobotInventoryPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  await requireProjectMember(robotId);
  const [data, items, raw, mode] = await Promise.all([getRobot(robotId), robotInventory(robotId), robotRawStock(robotId), getMode()]);
  if (!data) notFound();
  return (
    <div className="space-y-5">
      <div>
        <div translate="no" className="text-xs font-semibold tracking-wide text-subtle uppercase">{data.robot.name}</div>
        <h1 className="display text-3xl text-accent">Inventory</h1>
      </div>
      {/* Open at first; its header folds it away (Harel, 2026-11-07). */}
      <details open className="group/raw space-y-3">
        <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-2 select-none [&::-webkit-details-marker]:hidden">
          <span className="text-lg text-muted transition-transform duration-150 group-open/raw:rotate-90">›</span>
          <h2 className="text-lg font-semibold">Raw stock</h2>
          <span className="font-mono text-sm text-subtle tabular-nums">{raw.length}</span>
        </summary>
        <RawStockPlanner robotId={data.robot.id} groups={raw} canEdit={can(mode, "work")} />
      </details>
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Items</h2>
        <RobotInventory robotId={data.robot.id} items={items} />
      </section>
    </div>
  );
}
