"use client";

// What Scan made of the part (Harel, 2026-12-28: "it should count the teeth and give the correct by name
// suggestion"): what it is, as chips that can be taken off when they're wrong; the one question that
// tells the rest apart, answered by a tap; the items that fit, with or without a picture. When none of ours
// fits it says so, with Add, and never offers the nearest picture instead.

import { Fragment, useState } from "react";
import { getCategory } from "@/lib/inventory/categories";
import { factsOf, fitItems, type Reading } from "@/lib/recognize/match";
import type { Draft } from "../ItemForm";
import type { InvCategory, Item, Location } from "../types";
import { FoundItem, ScanHead, type ScanPick } from "./ScanFound";

const FIRST = 5; // shown before "Show all"

export function ScanAnswer({
  reading,
  sure,
  photo,
  items,
  categories,
  locations,
  pick,
  looking,
  parts,
  partsFirst = false,
  onAnswer,
  onUnknown,
  onAdd,
  onNone,
  onTaken,
  onOpenItem,
  onAgain,
  onDone,
}: {
  reading: Reading;
  sure: string | null; // the item it surely is
  photo: string | null;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick;
  looking: boolean; // the AI hasn't answered yet
  parts?: React.ReactNode; // the robots' parts it could be (components/scan/ScanAnywhere.tsx)
  partsFirst?: boolean; // it's one of those rather than one of ours
  onAnswer: (field: string, value: string) => void;
  onUnknown: (field: string) => void;
  onAdd?: (draft: Partial<Draft>) => void;
  onNone?: () => void;
  onTaken: (item: Item) => void;
  onOpenItem: (item: Item) => void;
  onAgain: () => void;
  onDone: () => void;
}) {
  const [all, setAll] = useState(false);
  const whole = fitItems(reading, items, categories);
  // What's on order fits first, so it's asked about only as far as those go (Harel, 2026-12-31).
  const first = pick?.one?.first;
  const near = first ? fitItems(reading, items.filter(first.has), categories) : null;
  const fit = near && near.items.length + near.partly.length > 0 ? near : whole;
  const one = sure ? items.find((i) => i.id === sure) : null;
  const every = [...new Set([...(one ? [one] : []), ...fit.items, ...fit.partly, ...whole.items, ...whole.partly])];
  const list = first ? [...every.filter(first.has), ...every.filter((i) => !first.has(i))] : every;
  const others = first ? list.findIndex((i) => !first.has(i)) : -1; // where the rest start
  const shown = all ? list : list.slice(0, FIRST);
  const cat = reading.categories.length === 1 ? getCategory(categories, reading.categories[0]) : undefined;
  const known = Object.entries(reading.must).filter(([, v]) => v.length === 1);
  const picked = pick ? items.reduce((n, i) => n + pick.countOf(i.id), 0) : 0;
  const own = one?.name || (!partsFirst && (fit.name || (list.length === 1 && list[0].name)));
  const title = own || (partsFirst ? "A part of a robot" : "Which one is it?");
  const nearest = list.length ? [] : nearCounts(reading, items, categories);

  return (
    <div className="space-y-3">
      <ScanHead title={title} ours={!own} photo={photo} looking={looking} note={one || partsFirst || !list.length ? undefined : list.length === 1 ? "In the inventory" : `${list.length} in the inventory could be it`} onAgain={onAgain} />

      {(cat || known.length > 0) && !one && !partsFirst && (
        <div className="flex flex-wrap gap-1.5">
          {cat && <Fact label={cat.noun || cat.label} onRemove={() => onUnknown("category")} />}
          {known.map(([field, [v]]) => (
            <Fact key={field} label={field === "teeth" ? `${v}T` : v} onRemove={() => onUnknown(field)} />
          ))}
        </div>
      )}

      {fit.ask && !one && !partsFirst && (
        <div className="space-y-1.5">
          <p className="text-sm font-semibold text-fg">{fit.ask.field === "teeth" ? "How many teeth?" : fit.ask.label}</p>
          <div className={`flex flex-wrap gap-1.5 ${fit.ask.choices.length > 12 ? "max-h-40 overflow-y-auto" : ""}`}>
            {fit.ask.choices.map((c) => (
              <button key={c.value} type="button" translate={fit.ask!.field === "category" ? undefined : "no"} className="btn min-h-11 px-3.5 tabular-nums active:scale-[0.98]" onClick={() => onAnswer(fit.ask!.field, c.value)}>
                {c.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {partsFirst && parts}

      {list.length > 0 ? (
        <ul className="space-y-2">
          {shown.map((item, n) => (
            <Fragment key={item.id}>
              {n === others && n > 0 && <li className="pt-1 text-sm font-semibold text-muted">{first!.rest}</li>}
              <FoundItem item={item} categories={categories} locations={locations} pick={pick} shelf={items} onOpenItem={onOpenItem} onTaken={onTaken} />
            </Fragment>
          ))}
        </ul>
      ) : (
        !partsFirst &&
        !looking && (
          <div className="panel space-y-3 p-4">
            <p className="font-semibold text-fg">{"Not in the inventory"}</p>
            {nearest.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm text-muted">Or is it</span>
                {nearest.map((t) => (
                  <button key={t} type="button" className="btn min-h-11 px-3.5 tabular-nums active:scale-[0.98]" onClick={() => onAnswer("teeth", String(t))}>
                    {`${t}T`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )
      )}
      {list.length > shown.length && (
        <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={() => setAll(true)}>
          {`Show all ${list.length}`}
        </button>
      )}

      {!partsFirst && parts}

      {onAdd && !partsFirst && !list.length && !looking && (
        <button
          type="button"
          className="btn-primary min-h-12 w-full justify-center active:scale-[0.98]"
          onClick={() => onAdd({ category: cat?.id ?? null, specs: Object.fromEntries(known.map(([k, [v]]) => [k, v])) })}
        >
          + Add it to the inventory
        </button>
      )}
      {onNone && (
        <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={onNone}>
          {list.length ? "None of these" : "Search the web for it"}
        </button>
      )}
      {pick && picked > 0 && (
        <button type="button" className="btn-primary min-h-12 w-full justify-center active:scale-[0.98]" onClick={onDone}>
          Done
        </button>
      )}
    </div>
  );
}

function Fact({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button type="button" onClick={onRemove} title="Not this" className="press flex min-h-9 items-center gap-1.5 rounded-full border border-accent/40 bg-accent/10 pr-2.5 pl-3 text-sm font-semibold text-accent tabular-nums active:scale-[0.97]">
      {label}
      <span aria-hidden className="text-base leading-none opacity-60">×</span>
    </button>
  );
}

// A count that none of ours has may be one off: the counts we do have beside it.
function nearCounts(r: Reading, items: Item[], cats: InvCategory[]): number[] {
  const teeth = Number(r.must.teeth?.[0]);
  if (!teeth) return [];
  const near = new Set<number>();
  for (const i of items) {
    const cat = getCategory(cats, i.category);
    if ((r.categories.length && !r.categories.includes(i.category)) || i.category === "belts") continue;
    const t = Number(factsOf(i, cat).teeth);
    if (t && t !== teeth && Math.abs(t - teeth) <= 2) near.add(t);
  }
  return [...near].sort((a, b) => a - b);
}
