"use client";

// What Scan recognised, the moment it does (Harel, 2026-12-27): our items it could be, or everything in
// the drawer whose code was read, each with one button: Take, or Add while picking for a lend.

import { FindButton } from "@/components/map/FindButton";
import { placeShot } from "@/components/map/PlacePicture";
import { Icon } from "@/components/ui/Icon";
import { StepButton } from "@/components/ui/Stepper";
import { getCategory } from "@/lib/inventory/categories";
import { formatStock } from "@/lib/inventory/stock";
import { nearestSizes, onShelf } from "@/lib/inventory/whereUnits";
import { canTake, TakeButton } from "../TakeWindow";
import { WhereUnits } from "../WhereUnits";
import type { InvCategory, Item, Location } from "../types";

// Lending's picking: how many of an item are picked, its limit, and its + / −.
// `one`: a single button per item in place of + / − (Unpack's Arrived, the Pit's Packed; Harel, 2026-12-31):
// `of` says what it reads (null: none for this item), `run` does it, and Scan goes on to the next one.
// `part`: a made part's sticker was read (its id, and the part a spare copy is of).
// `first`: the items it is most likely about (what's on order); the rest come after them, under `rest`.
// `place`: show the drawer's picture too, as what's found has to be put there.
export type ScanOne = {
  of: (item: Item) => { label: string; done?: boolean; disabled?: boolean } | null;
  run: (item: Item) => void;
  part?: (partIds: string[]) => void;
  first?: { has: (item: Item) => boolean; rest: string };
  place?: boolean;
};
export type ScanPick = { countOf: (id: string) => number; maxOf: (item: Item) => number; onStep: (id: string, d: -1 | 1) => void; one?: ScanOne };

// The one button of `pick.one`.
export function OneButton({ one, item, onRan, className = "btn-primary min-h-12 shrink-0 px-5 active:scale-[0.98]" }: { one: ScanOne; item: Item; onRan?: (item: Item) => void; className?: string }) {
  const act = one.of(item);
  if (!act) return null;
  if (act.done) return <span className="shrink-0 rounded-lg px-3 py-2 text-sm font-semibold text-ok">✓ {act.label}</span>;
  return (
    <button type="button" className={className} disabled={act.disabled} onClick={() => (one.run(item), onRan?.(item))}>
      {act.label}
    </button>
  );
}

export function ScanFound({
  title,
  note,
  photo,
  items,
  categories,
  locations,
  pick,
  shelf,
  looking = false,
  onOpenItem,
  onAgain,
  onNone,
  onTaken,
  onDone,
}: {
  title: string;
  note?: string;
  photo: string | null;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  pick?: ScanPick;
  shelf?: Item[]; // every item, for the nearest sizes of one that's nowhere
  looking?: boolean; // the AI hasn't answered yet: the list may still change
  onOpenItem: (item: Item) => void;
  onAgain: () => void;
  onNone?: () => void; // not one of these: look it up on the web and add it
  onTaken?: (item: Item) => void; // Take or Add was pressed on it: that's what the camera saw
  onDone: () => void;
}) {
  const picked = pick ? items.reduce((n, i) => n + pick.countOf(i.id), 0) : 0;
  const first = pick?.one?.first;
  const sorted = first ? [...items.filter(first.has), ...items.filter((i) => !first.has(i))] : items;
  return (
    <div className="space-y-3">
      <ScanHead title={title} note={note} photo={photo} looking={looking} onAgain={onAgain} />

      {items.length === 0 && <p className="panel p-4 text-sm text-muted">No items are kept here.</p>}
      <ul className="space-y-2">
        {sorted.map((item) => (
          <FoundItem key={item.id} item={item} categories={categories} locations={locations} pick={pick} shelf={shelf} onOpenItem={onOpenItem} onTaken={onTaken} />
        ))}
      </ul>

      {onNone && (
        <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={onNone}>
          None of these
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

export function ScanHead({ title, note, photo, looking = false, ours = false, onAgain }: { title: string; note?: string; photo: string | null; looking?: boolean; ours?: boolean; onAgain: () => void }) {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- a local data: URL */}
      {photo && <img src={photo} alt="The photo" className="h-12 w-12 shrink-0 rounded-lg object-cover" />}
      <div className="min-w-0 flex-1">
        {/* `ours`: the app's own words, not an item's name. */}
        <h3 dir="auto" translate={ours ? undefined : "no"} className="line-clamp-2 text-lg leading-tight font-semibold text-fg">{title}</h3>
        {(looking || note) && <p className={`text-xs text-muted ${looking ? "animate-pulse" : ""}`}>{looking ? "Looking closer…" : note}</p>}
      </div>
      <button type="button" className="btn min-h-11 shrink-0 active:scale-[0.98]" onClick={onAgain}>
        ↺ Scan again
      </button>
    </div>
  );
}

// One of our items it could be: what it is, how many there are and where, and its one button.
// `shelf`: every item, for the nearest sizes when this one is nowhere.
export function FoundItem({ item, categories, locations, pick, shelf, onOpenItem, onTaken }: { item: Item; categories: InvCategory[]; locations: Location[]; pick?: ScanPick; shelf?: Item[]; onOpenItem: (item: Item) => void; onTaken?: (item: Item) => void }) {
  const cat = getCategory(categories, item.category);
  const picture = item.thumbUrl ?? cat?.imageUrl ?? null;
  const count = pick?.countOf(item.id) ?? 0;
  const max = pick?.maxOf(item) ?? 0;
  const left = item.sheet ? item.inStock : onShelf(item); // what's there to take: not what systems hold
  // Where it is, as the zone's photo round its drawer (2026-12-30), on a line of its own under the name, as a
  // phone's row has no room for it beside Take. No photo: the map icon in the row, as before.
  const pictured = (!pick || !!pick.one?.place) && !!placeShot(locations, item.locationId);
  return (
    <li className={`rounded-xl border bg-raised/60 p-2 ${count ? "border-accent" : "border-line"}`}>
      <div className="flex items-center gap-3">
        <button type="button" className="press flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.98]" onClick={() => onOpenItem(item)}>
          <span className="thumb-well flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg">
            {picture ? (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
              <img src={picture} alt="" className={`h-full w-full object-contain p-1 ${item.thumbUrl ? "" : "opacity-60"}`} />
            ) : (
              <Icon name="box" className="h-6 w-6 text-subtle" />
            )}
          </span>
          <span className="min-w-0">
            <span dir="auto" translate="no" className="line-clamp-3 leading-snug font-semibold break-words text-fg">{item.name}</span>
            <span className={`block text-sm tabular-nums ${left > 0 ? "text-muted" : "text-bad"}`}>{item.sheet ? `${formatStock(left, true)} sheets` : `${left} on the shelf`}</span>
          </span>
        </button>
        {!pick && !pictured && <FindButton places={locations} placeId={item.locationId} />}
        {!pick ? (
          canTake(item) && <TakeButton item={item} className="btn-primary min-h-12 shrink-0 px-5 active:scale-[0.98]" onTaken={() => onTaken?.(item)} />
        ) : pick.one ? (
          <OneButton one={pick.one} item={item} onRan={onTaken} />
        ) : count > 0 ? (
          <span className="flex shrink-0 items-center gap-1.5">
            <StepButton step={-1} size="lg" onClick={() => pick.onStep(item.id, -1)} />
            <span className="min-w-7 text-center font-mono text-lg font-semibold tabular-nums">{count}</span>
            <StepButton step={1} size="lg" onClick={() => pick.onStep(item.id, 1)} disabled={count >= max} />
          </span>
        ) : (
          <button type="button" className="btn-primary min-h-12 shrink-0 px-5 active:scale-[0.98]" disabled={max < 1} title={max < 1 ? "Can't be lent" : undefined} onClick={() => (pick.onStep(item.id, 1), onTaken?.(item))}>
            Add
          </button>
        )}
      </div>
      {pictured && (
        <div className="mt-2 flex pl-19">
          <FindButton picture places={locations} placeId={item.locationId} />
        </div>
      )}
      {/* Where the units are when the shelf has none, so nobody searches the drawer (Harel, 2026-12-31). */}
      {!pick && onShelf(item) <= 0 && (
        <WhereUnits
          item={item}
          nearest={shelf && nearestSizes(item, shelf)}
          onOpen={(id) => {
            const other = shelf?.find((i) => i.id === id);
            if (other) onOpenItem(other);
          }}
          className="mt-2 border-t border-line pt-2"
        />
      )}
    </li>
  );
}
