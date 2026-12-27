"use client";

import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import type { Shelf } from "./types";

// A bought part's name where it has an inventory item: the item's own, opening the item's window
// over the page, not the shop's site (Harel, 2026-12-27). That window's title links to the shop.
export function ItemName({ item, className = "" }: { item: Shelf; className?: string }) {
  const { openItem } = useInventoryPopup();
  return (
    <button
      type="button"
      dir="auto"
      translate="no"
      onClick={(e) => {
        e.stopPropagation();
        openItem(item.itemId);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      title={item.itemName}
      className={`press block max-w-full truncate text-left text-sky-500 underline-offset-2 hover:underline dark:text-sky-400 ${className}`}
    >
      {item.itemName}
    </button>
  );
}
