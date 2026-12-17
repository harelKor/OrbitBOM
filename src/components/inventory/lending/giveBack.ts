"use client";

import { settleBorrowedItem, type LendResult } from "@/app/(app)/inventory/lending/actions";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";

// After a Give back on a borrow (Lend to us, Harel 2026-12-17): says how many the shelf didn't have
// (they stay on the borrow, still owed), then asks about each item made just for the borrow that is
// now back to 0: keep it on the shelf at 0, or delete it (Recently deleted keeps it 30 days).
// Closing the window keeps it. Without the right to delete, nothing is asked.
export async function afterGiveBack(r: LendResult, canDelete: boolean) {
  if (r.short) toast(`${r.short} weren't on the shelf, so they're still on the borrow.`, true);
  for (const item of r.leftovers ?? []) {
    if (!canDelete) break;
    const del = await askConfirm({
      title: `${item.name} is back to 0`,
      body: "It was added to Inventory for this borrow. Keep it on the shelf at 0, or delete it? Deleted items stay in Settings → Recently deleted for 30 days.",
      confirm: "Delete",
      cancel: "Keep at 0",
      danger: true,
    });
    const done = await safeAction(() => settleBorrowedItem(item.id, !del));
    if (done.error) toast(done.error, true);
    else if (del) toast(`Deleted ${item.name}.`);
  }
}
