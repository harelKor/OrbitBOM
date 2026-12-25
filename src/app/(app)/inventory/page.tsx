import { InventoryCrumbs } from "@/components/inventory/InventoryCrumbs";
import { InventoryHome } from "@/components/inventory/work/InventoryHome";
import { requireMember } from "@/lib/auth";
import { listInventory, shelfForPage } from "@/lib/data/inventory";
import { listInventoryActions } from "@/lib/data/inventoryActions";
import { lendingSummary } from "@/lib/data/lending";

// The Inventory home (plan/inventory-work.md): Find, Low and Count, and All items: search first, then
// a box per category and the Short for robots card, then Recent actions and All items, and at the
// bottom the Lent to teams box.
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
      <InventoryHome {...shelfForPage(inventory)} actions={actions} lending={lending} />
    </div>
  );
}
