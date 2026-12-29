import Link from "next/link";
import { notFound } from "next/navigation";
import { InventoryView } from "@/components/inventory/InventoryView";
import { listInventory, shelfForPage } from "@/lib/data/inventory";
import { listLends, memberOptions } from "@/lib/data/lends";
import { requireCapability } from "@/lib/mode";
import { lendProjects } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Lent items · OrbitParts" };

// Lend to team's picking (Harel, 2026-12-04): the shelf as on Inventory, where a tap or a card's +
// picks what goes; Next opens the lend window. `?lend=<id>`: the open card's +, adding to that lend.
// `?to=us`: Lend to us (Harel, 2026-12-17): what another team lends us, any count, New item for
// what the shelf has never had. `?to=project`: Lend to project (Harel, 2026-12-27), one of our own.
export default async function LendPickPage({ searchParams }: { searchParams: Promise<{ lend?: string; to?: string }> }) {
  await requireCapability("work");
  const { lend, to } = await searchParams;
  const project = !lend && to === "project";
  const [inventory, members, lends, projects] = await Promise.all([listInventory(), memberOptions(), lend ? listLends() : [], project ? lendProjects() : undefined]);
  const target = lend ? lends.find((l) => l.id === lend && isUuid(lend)) : null;
  if (lend && !target) notFound();
  const direction = target ? target.direction : to === "us" ? "in" : "out";
  const inward = direction === "in";
  return (
    <div className="space-y-4">
      <div>
        <nav aria-label="Route" className="flex flex-wrap items-center gap-1 text-xs font-semibold tracking-wide text-subtle uppercase">
          <Link href="/inventory" className="press inline-flex items-center rounded px-1 hover:text-accent active:scale-[0.98] pointer-coarse:min-h-9">
            Inventory
          </Link>
          <span>/</span>
          <Link href="/inventory/lending" className="press inline-flex items-center rounded px-1 hover:text-accent active:scale-[0.98] pointer-coarse:min-h-9">
            Lent items
          </Link>
          <span>/</span>
        </nav>
        <h1 className="display text-3xl text-accent max-sm:pr-12">{target ? `Add to ${target.team}` : inward ? "Lend to us" : project ? "Lend to project" : "Lend to team"}</h1>
        <p className="text-sm text-muted">
          {inward ? "Find what they're lending us and tap it, + for more of one, or New item for something we've never had. Then Next." : "Tap the items to lend, + for more of one, then Next."}
        </p>
      </div>
      <InventoryView {...shelfForPage(inventory)} scope={{ kind: "home" }} lend={{ target: target ? { id: target.id, team: target.team } : null, members, direction, projects }} />
    </div>
  );
}
