"use client";

import { Icon } from "@/components/ui/Icon";
import { FindButton } from "@/components/map/FindButton";
import { getCategory } from "@/lib/inventory/categories";
import type { Item, Location, Lookups } from "../types";
import { useInventoryPopup } from "../InventoryPopup";

// An item's picture and name (a tap opens its window), as Find, Low and Count show it.
export function ItemFace({ item, categories, line, small = false }: { item: Item; categories: Lookups["categories"]; line?: React.ReactNode; small?: boolean }) {
  const { openItem } = useInventoryPopup();
  const own = item.thumbUrl;
  const picture = own ?? getCategory(categories, item.category)?.imageUrl ?? null;
  return (
    <button type="button" onClick={() => openItem(item.id, item)} className="press flex min-w-0 flex-1 items-center gap-3 text-left">
      <span className={`thumb-well flex shrink-0 items-center justify-center overflow-hidden rounded-xl ${small ? "h-11 w-11" : "h-14 w-14"}`}>
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={picture} alt="" loading="lazy" className={`h-full w-full object-contain p-1 ${own ? "" : "opacity-60"}`} />
        ) : (
          <Icon name="box" className="h-5 w-5 text-slate-400" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span translate="no" dir="auto" className={`line-clamp-2 leading-snug font-bold ${small ? "text-sm" : "text-base"}`}>
          {item.name}
        </span>
        {line && <span className="line-clamp-2 text-sm text-muted">{line}</span>}
      </span>
    </button>
  );
}

const MAP = "press flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accent text-accent dark:text-fg";
export function WhereButton({ place, locations, name }: { place: string | null; locations: Location[]; name: string }) {
  if (!place) return <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-center text-[0.625rem] leading-tight text-muted">No place</span>;
  return <FindButton places={locations} placeId={place} title={`Where is ${name}?`} className={MAP} />;
}
