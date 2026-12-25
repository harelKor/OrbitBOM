import { InventoryCrumbs } from "@/components/inventory/InventoryCrumbs";
import { InventoryView } from "@/components/inventory/InventoryView";
import { requireMember } from "@/lib/auth";
import { listInventory, shelfForPage } from "@/lib/data/inventory";
import { listInventoryActions } from "@/lib/data/inventoryActions";
import { lendingSummary } from "@/lib/data/lending";

export const metadata = { title: "Inventory · OrbitParts" };

// The Inventory home: search first, then a box per category and the Short for robots card, then
// Recent actions and All items, and at the bottom the Lent to teams box.
export default async function InventoryPage() {
  const member = await requireMember();
  const [inventory, actions] = await Promise.all([listInventory(), listInventoryActions(member.id)]);
  const lending = await lendingSummary(inventory);
  return (
    <div className="space-y-4">
      <div>
        <InventoryCrumbs categories={inventory.categories} />
        <h1 className="display text-3xl text-accent max-sm:pr-12">Inventory</h1>
      </div>
      <InventoryView {...shelfForPage(inventory)} actions={actions} lending={lending} scope={{ kind: "home" }} />
    </div>
  );
}
