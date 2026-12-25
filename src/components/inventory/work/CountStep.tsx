"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { setItemLocation } from "@/app/(app)/inventory/actions";
import { ShopMap } from "@/components/map/ShopMap";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { StepButton } from "@/components/ui/Stepper";
import { Nothing } from "@/components/ui/Steps";
import { toast } from "@/components/ui/Toaster";
import { placeIndex, placeWord } from "@/lib/inventory/places";
import { formatStock } from "@/lib/inventory/stock";
import { NOWHERE, countedLately, itemsAt, lineOf, placeOf, placesToCount } from "@/lib/inventory/work";
import { safeAction } from "@/lib/safeAction";
import { LocationPicker } from "../LocationPicker";
import type { Item, Lookups } from "../types";
import { ItemFace } from "./ItemRow";

// Count: pick a drawer on the shop map, tick what's there with its real number. What was counted in
// the last month is done, so two people can split a zone and pick up where the other stopped.
export function CountStep({ items, lookups, work, busy, save }: { items: Item[]; lookups: Lookups; work: boolean; busy: boolean; save: (rows: { id: string; amount?: number }[]) => void }) {
  const { locations, groups, categories } = lookups;
  const [now] = useState(() => Date.now());
  const at = useSearchParams().get("at");
  const byId = useMemo(() => placeIndex(locations), [locations]);
  const left = useMemo(() => placesToCount(items, locations, groups, now), [items, locations, groups, now]);
  const nowhere = left.get(NOWHERE);
  const place = at && at !== NOWHERE ? byId.get(at) : null;
  const here = at && (place || at === NOWHERE) ? itemsAt(items, at, groups, byId) : [];
  const todo = here.filter((i) => !countedLately(i, now));
  const done = here.filter((i) => countedLately(i, now));
  const total = items.length;
  const counted = items.filter((i) => countedLately(i, now)).length;
  // On a phone the map fills the screen: a picked drawer's list comes into view under it.
  const list = useRef<HTMLDivElement>(null);
  const first = useRef(at);
  useEffect(() => {
    if (at && at !== first.current && matchMedia("(max-width: 1023px)").matches) list.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    first.current = at;
  }, [at]);
  const go = (id: string | null) => pushQuery({ tab: "count", at: id });

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-base font-semibold">{`${counted} of ${total} items counted this month`}</p>
        <div className="h-2 overflow-hidden rounded-full bg-raised" aria-hidden>
          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${total ? (counted / total) * 100 : 0}%` }} />
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-6">
        <div className="space-y-3 lg:sticky lg:top-16">
          <ShopMap places={locations} mode="pick" selectedId={place?.id ?? null} onPick={(id) => go(id)} className="h-[min(46dvh,24rem)] w-full" />
          {!!nowhere && (
            <button type="button" onClick={() => go(NOWHERE)} aria-pressed={at === NOWHERE} className={`press flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border px-4 text-base font-semibold ${at === NOWHERE ? "border-accent bg-accent/10" : "border-line-strong bg-surface"}`}>
              Items with no place
              <span className="font-mono tabular-nums">{nowhere.total}</span>
            </button>
          )}
        </div>

        <div ref={list} className="mt-4 scroll-mt-16 space-y-3 lg:mt-0">
          {!at ? (
            <Nothing>Tap a zone or a drawer on the map to count what&apos;s in it.</Nothing>
          ) : (
            <>
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold">{at === NOWHERE ? "No place yet" : placeWord(place ?? undefined)}</h2>
                <p className="text-sm font-semibold text-muted">{here.length ? `${done.length} of ${here.length} counted` : ""}</p>
              </div>
              {!here.length && <Nothing>No items are kept here.</Nothing>}
              <ul className="space-y-2">
                {todo.map((i) => (
                  <CountRow key={i.id} item={i} lookups={lookups} work={work} nowhere={at === NOWHERE} line={lineOf(i, categories)} save={save} />
                ))}
              </ul>
              {work && todo.length > 1 && (
                <button type="button" disabled={busy} onClick={() => save(todo.map((i) => ({ id: i.id })))} className="btn min-h-12 w-full justify-center text-base">
                  The rest is right as it says
                </button>
              )}
              {done.length > 0 && (
                <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
                  {done.map((i) => (
                    <li key={i.id} className="flex items-center gap-3 px-3 py-2">
                      <CheckIcon className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                      <ItemFace small item={i} categories={categories} />
                      <span className="font-mono text-lg font-bold tabular-nums">{formatStock(i.inStock, i.sheet)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function CountRow({ item, lookups, work, nowhere, line, save }: { item: Item; lookups: Lookups; work: boolean; nowhere: boolean; line: string; save: (rows: { id: string; amount?: number }[]) => void }) {
  const [typed, setTyped] = useState<number | null>(null);
  const n = typed ?? item.inStock;
  // Sheets, items kept in several conditions and PC stations are counted in their window; ✓ here
  // says the number shown is right.
  const plain = !item.sheet && !item.variants.length && !item.station;
  const set = (v: number) => setTyped(Math.max(0, Math.min(100000, v)));
  return (
    <li className="rounded-2xl border border-line-strong bg-surface p-3">
      <div className="flex items-center gap-2">
        <ItemFace small item={item} categories={lookups.categories} line={line} />
        {nowhere && work && (
          <LocationPicker
            locations={lookups.locations}
            value={placeOf(item, lookups.groups)}
            onChange={async (id) => {
              const r = await safeAction(() => setItemLocation(item.id, id));
              if (r.error) toast(r.error, true);
            }}
            ariaLabel={`Choose a place for ${item.name}`}
            className="btn min-h-11 shrink-0"
          >
            <Icon name="map" />
            Set place
          </LocationPicker>
        )}
      </div>
      <div className="mt-2 flex items-center justify-end gap-2">
        {plain && work ? (
          <span className="flex items-center gap-1">
            <StepButton step={-1} size="lg" quiet disabled={n <= 0} onClick={() => set(n - 1)} />
            <input
              value={String(n)}
              onChange={(e) => set(Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
              onFocus={(e) => e.currentTarget.select()}
              onKeyDown={(e) => e.key === "Enter" && save([{ id: item.id, ...(n !== item.inStock && { amount: n }) }])}
              inputMode="numeric"
              aria-label={`How many ${item.name} are there`}
              className="input h-11 w-20 px-1 text-center font-mono text-xl font-bold tabular-nums"
            />
            <StepButton step={1} size="lg" quiet onClick={() => set(n + 1)} />
          </span>
        ) : (
          <span className="font-mono text-xl font-bold tabular-nums">{formatStock(item.inStock, item.sheet)}</span>
        )}
        {work && (
          <button type="button" onClick={() => save([{ id: item.id, ...(plain && n !== item.inStock && { amount: n }) }])} aria-label={`${item.name}: that's the count`} className="press ml-1 flex h-12 w-14 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-white active:scale-[0.96]">
            <CheckIcon className="h-7 w-7" />
          </button>
        )}
      </div>
    </li>
  );
}
