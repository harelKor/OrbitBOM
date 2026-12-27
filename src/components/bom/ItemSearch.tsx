"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { inventoryPicker } from "@/app/(app)/inventory/actions";
import { AddBox } from "@/components/inventory/AddBox";
import { Icon } from "@/components/ui/Icon";
import { groupOf } from "@/config/inventory";
import { formatStock } from "@/lib/inventory/stock";
import { read } from "@/lib/reads";

export type PickedItem = { id: string; name: string; stock: string };
type Shelf = Awaited<ReturnType<typeof inventoryPicker>>;

// Add Manual Part's name box: the same Add box as Inventory's and Orders' (Harel, 2026-12-27), its
// results dropping down under it: the shelf, the shops, "Search the web". An item picked, or a product
// added from the results, becomes the part; a name with nothing picked is a part of its own. Raw stock
// isn't offered: a part is made from it (the Material box).
export function ItemSearch({ name, setName, picked, onPick }: { name: string; setName: (name: string) => void; picked: PickedItem | null; onPick: (item: PickedItem | null) => void }) {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    read("inventoryPicker").then((d) => live && setShelf(d), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);
  const items = useMemo(() => {
    const raw = new Set(shelf?.categories.filter((c) => groupOf(c.group) === "consumables").map((c) => c.id));
    return shelf?.items.filter((i) => !raw.has(i.category)) ?? [];
  }, [shelf]);
  const adding = useRef<string | null>(null); // the new item being saved: its name comes before its id

  if (picked)
    return (
      <div className="flex min-h-12 items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/5 py-1.5 pr-1.5 pl-3.5">
        <span className="min-w-0 flex-1">
          <span translate="no" dir="auto" className="block truncate font-semibold text-fg">{picked.name}</span>
          <span className="block text-xs text-muted">
            <span>Bought part from the inventory</span>
            {" · "}
            <span className="tabular-nums">{`${picked.stock} on the shelf`}</span>
          </span>
        </span>
        <button type="button" onClick={() => onPick(null)} className="press flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-subtle hover:text-fg" aria-label="Pick another item">
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
    );
  return (
    <AddBox
      q={name}
      setQ={setName}
      items={items}
      categories={shelf?.categories ?? []}
      locations={shelf?.locations ?? []}
      conditions={shelf?.conditions ?? []}
      defaultCategory={null}
      placeholder="Part name: type to search, or paste a link"
      pickHint="click to use it"
      floating
      loading={!shelf && !failed}
      onAdding={(i) => (adding.current = i.name)}
      onPick={(id, made) => {
        const i = items.find((x) => x.id === id);
        onPick({ id, name: i?.name ?? ((made && adding.current) || name), stock: i ? formatStock(i.inStock, i.sheet) : "0" });
      }}
    />
  );
}
