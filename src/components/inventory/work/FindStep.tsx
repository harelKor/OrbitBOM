"use client";

import { useMemo, useRef, useState } from "react";
import { CategoryBoxes, pushQuery } from "@/components/ui/CategoryBoxes";
import { Icon } from "@/components/ui/Icon";
import { StepButton } from "@/components/ui/Stepper";
import { usePhone } from "@/components/ui/usePhone";
import { groupOf } from "@/config/inventory";
import type { RecentAction } from "@/lib/data/actions";
import { formatStock } from "@/lib/inventory/stock";
import { findItems, lineOf, placeOf } from "@/lib/inventory/work";
import { useInventoryPopup } from "../InventoryPopup";
import { ScanButton } from "../ScanButton";
import type { Item, Lookups } from "../types";
import { useVariantStep } from "../Variants";
import { ItemFace, WhereButton } from "./ItemRow";

const MANY = 30;

// Find: type or scan, see where it is and how many there are, take some or bring some back.
export function FindStep({ items, lookups, actions, work, step, onAdd }: { items: Item[]; lookups: Lookups; actions: RecentAction[]; work: boolean; step: (id: string, delta: number, variantId?: string) => void; onAdd: (text: string) => void }) {
  const { categories, conditions, locations, groups } = lookups;
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const phone = usePhone();
  const query = q.trim();
  const found = useMemo(() => findItems(items, categories, query), [items, categories, query]);
  // What the shop used in the last days, once each: usually what someone comes back for.
  const lately = useMemo(() => {
    const ids = [...new Set(actions.flatMap((a) => a.thumbs.map((t) => t.id)))];
    const by = new Map(items.map((i) => [i.id, i]));
    return ids.flatMap((id) => by.get(id) ?? []).slice(0, 6);
  }, [actions, items]);
  const counts = useMemo(() => {
    const groupBy = new Map(categories.map((c) => [c.id, c.group]));
    const m = new Map<string, { count: number }>();
    for (const i of items) for (const key of [i.category, groupOf(groupBy.get(i.category))]) m.set(key, { count: (m.get(key)?.count ?? 0) + 1 });
    return m;
  }, [items, categories]);
  const row = (i: Item) => <FindRow key={i.id} item={i} lookups={{ categories, conditions, locations, groups }} work={work} step={step} />;
  const set = (text: string) => {
    setQ(text);
    setAll(false);
  };

  return (
    <div className="space-y-5">
      <div className="flex gap-2">
        <label className="relative min-w-0 flex-1">
          <Icon name="search" className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-muted" />
          <input
            ref={box}
            type="search"
            dir="auto"
            value={q}
            onChange={(e) => set(e.target.value)}
            placeholder="What do you need?"
            aria-label="Find an item"
            enterKeyHint="search"
            className="input min-h-14 rounded-2xl pr-3 pl-12 text-lg"
          />
        </label>
        {phone && <ScanButton onCode={set} items={items} categories={categories} />}
      </div>

      {query ? (
        <>
          {found.length > 0 && <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">{found.slice(0, all ? undefined : MANY).map(row)}</ul>}
          {found.length > MANY && !all && (
            <button type="button" onClick={() => setAll(true)} className="btn min-h-12 w-full justify-center text-base">
              Show all {found.length}
            </button>
          )}
          {!found.length && <p className="text-base text-muted">Nothing on the shelf by that name.</p>}
          {work && (
            <button type="button" onClick={() => onAdd(query)} className="btn min-h-12 max-w-full text-base">
              <Icon name="box" className="h-5 w-5" />
              <span className="truncate">
                Add <span translate="no">{query}</span> to Inventory
              </span>
            </button>
          )}
        </>
      ) : (
        <>
          {lately.length > 0 && (
            <section className="space-y-2">
              <h2 className="text-lg font-bold">Used lately</h2>
              <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">{lately.map(row)}</ul>
            </section>
          )}
          <section className="space-y-2">
            <h2 className="text-lg font-bold">Or look by kind</h2>
            <CategoryBoxes compact categories={categories} counts={counts} group={null} onGroup={(g) => pushQuery({ group: g })} />
          </section>
        </>
      )}
    </div>
  );
}

function FindRow({ item, lookups, work, step }: { item: Item; lookups: Lookups; work: boolean; step: (id: string, delta: number, variantId?: string) => void }) {
  const { openItem } = useInventoryPopup();
  const place = placeOf(item, lookups.groups);
  const variant = useVariantStep(item, lookups.conditions, (delta, _size, variantId) => step(item.id, delta, variantId));
  // A sheet's pieces and a PC station are changed in the item's window.
  const steps = work && !item.sheet && !item.station;
  return (
    <li className="flex flex-wrap items-center justify-end gap-x-2 gap-y-2 rounded-2xl border border-line-strong bg-surface p-3">
      <span className="flex min-w-0 basis-full items-center gap-2 sm:basis-0 sm:grow">
        <ItemFace item={item} categories={lookups.categories} line={lineOf(item, lookups.categories)} />
        <WhereButton place={place} locations={lookups.locations} name={item.name} />
      </span>
      {steps ? (
        <span className="flex items-center gap-1">
          {variant.chooser}
          <StepButton step={-1} size="xl" quiet disabled={item.inStock < 1} onClick={(e) => variant.step(-1, e)} label={`Take one ${item.name}`} />
          <span className={`min-w-14 text-center font-mono text-2xl font-bold tabular-nums ${item.inStock > 0 ? "" : "text-rose-600 dark:text-rose-400"}`}>{formatStock(item.inStock)}</span>
          <StepButton step={1} size="xl" quiet onClick={(e) => variant.step(1, e)} label={`Bring back one ${item.name}`} />
        </span>
      ) : (
        <button type="button" onClick={() => openItem(item.id, item)} className="press min-h-12 px-2 text-right">
          <span className={`font-mono text-2xl font-bold tabular-nums ${item.inStock > 0 ? "" : "text-rose-600 dark:text-rose-400"}`}>{formatStock(item.inStock, item.sheet)}</span>
        </button>
      )}
      {item.note && (
        <p translate="no" dir="auto" className="basis-full text-sm text-fg-2">
          {item.note}
        </p>
      )}
    </li>
  );
}
