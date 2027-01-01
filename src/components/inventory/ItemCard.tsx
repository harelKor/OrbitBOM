"use client";

import { StepButton } from "@/components/ui/Stepper";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo, useState, useTransition } from "react";
import { sendItemToReleased, setItemLocation } from "@/app/(app)/inventory/actions";
import { textOn } from "@/components/bom/options";
import { formatPrice, setCurrency, useCurrency } from "@/components/cots/currency";
import { NoteCloud } from "@/components/bom/NoteCloud";
import { Popover } from "@/components/bom/Popover";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { CheckBadge } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { softStatusTint } from "@/components/ui/statusTint";
import { cardSize, getCategory } from "@/lib/inventory/categories";
import { hasSeasonNeed, missing, neededFor, orderHref, standing, type NeedView, type Standing } from "@/lib/inventory/season";
import { elsewhere, heldUnits, type HeldUnits } from "@/lib/inventory/counting";
import { type PieceBase, canTakePiece, formatStock, formatStockExact, isSheetGoods, parseSize, parseStock, pieceBase, pieceLabel, pieceRatio, pieceRows, sortedRows } from "@/lib/inventory/stock";
import { useCan } from "@/components/shell/ModeContext";
import { askHeld, type CountTold, type HeldPick } from "./CountQuestion";
import { useInventoryPopup } from "./InventoryPopup";
import { LocationPicker } from "./LocationPicker";
import { FindButton } from "@/components/map/FindButton";
import { SeasonTag } from "./SeasonTag";
import { TakeButton } from "./TakeWindow";
import type { Condition, InvCategory, Item, Location } from "./types";
import { VariantDots, useVariantStep } from "./Variants";

// Seeded conditions carry a colour name (FRCBOM's); ones added since carry a hex colour.
const NAMED: Record<string, string> = { emerald: "#10b981", amber: "#f59e0b", rose: "#f43f5e", sky: "#0ea5e9", slate: "#64748b", violet: "#8b5cf6" };
// The Short views' card colours, the BOM's: Reproduction red, the Order List's orange, In Stock green.
const TINT: Record<Standing, string> = { short: "Reproduction", ordered: "In Order List", ok: "In Stock" };

// Every item with a Season need (a robots need in the Robots view) wears its standing on every
// page: red short, orange on order, green covered. Without one it keeps the plain card, unless
// it's on order (Harel, 2026-10-28).
export function standingTint(item: Item, view: NeedView) {
  const state = standing(item, view);
  const needed = view === "robots" ? neededFor(item, view) != null : hasSeasonNeed(item);
  return needed || state === "ordered" ? softStatusTint(TINT[state]) : undefined;
}

export const conditionColor = (color: string) => NAMED[color] ?? color;

// Undoes `.card-overlay`'s zoom (globals.css: it shrinks what floats over a card with the card size slider),
// so the count reads the same on small cards. Keep the two formulas the same.
const FULL_SIZE: React.CSSProperties = { zoom: "calc(1 / clamp(0.55, calc(0.3 + var(--card-scale, 1) * 0.7), 1))" };

// An item's name: like a COTS part, it opens the product's page when the item has a link
// (light blue, a ▾ to pick when there are several); otherwise it opens the item's window.
export function ProductName({ item, className = "", wrap = false }: { item: Pick<Item, "id" | "name" | "cotsLinks">; className?: string; wrap?: boolean }) {
  const { openItem } = useInventoryPopup();
  const [first, ...more] = item.cotsLinks;
  const fit = wrap ? "line-clamp-2 break-words" : "truncate";
  if (!first)
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openItem(item.id);
        }}
        dir="auto" translate="no" className={`min-w-0 text-left text-fg hover:text-accent ${fit} ${className}`} title={item.name}>
        {item.name}
      </button>
    );
  return (
    <span className={`flex min-w-0 items-center gap-1 ${className}`} onClick={(e) => e.stopPropagation()}>
      <a dir="auto" translate="no" href={first.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className={`min-w-0 ${fit} text-info underline-offset-2 hover:underline`} title={`${item.name} · ${first.site || hostOf(first.url)}`}>
        {item.name}
      </a>
      {more.length > 0 && (
        <Popover hideCaret triggerClassName="shrink-0 text-xs text-info" trigger={<span aria-label="Other product links">▾</span>}>
          {() => (
            <ul className="space-y-1 p-1 text-sm">
              {item.cotsLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noreferrer" className="block truncate rounded-md px-2 py-1.5 text-info hover:bg-raised">
                    {l.site || hostOf(l.url)}
                    {l.priceUsd != null && <span className="ml-2 font-mono text-xs text-ok tabular-nums">${l.priceUsd.toFixed(2)}</span>}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </Popover>
      )}
    </span>
  );
}

// An inventory item as a compact 4:3 card, like the part cards: the picture (its product photo,
// else a linked part's Onshape thumbnail, else the category's picture) with the category,
// condition and location tags on it (category and condition open their page, the location filters
// the page in place), big red − / green + and the count
// (tap it to type the real count) over what's needed ("3 / 6": the view's need, the bigger of the
// season's and the robots' elsewhere), then the name and how the robots use it. The left edge
// takes the condition's colour. A short item gets a cart on its picture that sends what's missing
// to Released; once it's on order the cart and the card turn orange and the cart opens that COTS
// card. The card is washed red, orange or green by its standing. Anywhere else on the card opens the
// item's window; a linked name opens the product. With onToggleSelect (the page's Move / Delete),
// a tap anywhere selects the card instead. hideCategory drops the category tag inside a category.
export const ItemCard = memo(function ItemCard({
  item,
  categories,
  condition,
  conditions,
  location,
  locations,
  view = "any",
  onStep,
  onCount,
  hideCategory = false,
  hideSeason = false,
  hidePrice = false,
  selected,
  onToggleSelect,
  glow,
  lendCount,
  onLendStep,
  borrow = false,
}: {
  item: Item;
  // Lend to team's picking (Harel, 2026-12-04): how many of it go, and its + / − (the − shows once
  // one is picked). The shelf's own − / + leave the card meanwhile.
  lendCount?: number;
  onLendStep?: (delta: -1 | 1) => void;
  borrow?: boolean; // Lend to us: any count, whatever the shelf has (Harel, 2026-12-17)
  hideCategory?: boolean;
  hidePrice?: boolean; // Show prices is off (Harel, 2026-12-27)
  hideSeason?: boolean; // All items filtered to one season: its tag would say the same on every card
  glow?: "lit" | "fade"; // just added: a warm light until the next click, then it fades
  selected?: boolean;
  onToggleSelect?: () => void;
  view?: NeedView;
  categories: InvCategory[];
  condition?: { id: string; label: string; color: string };
  // Every condition: an item with variants shows their dots and asks which one − / + moves.
  conditions?: Condition[];
  location?: { id: string; name: string };
  // With every place, the card's map icon opens the shop map and flies to it.
  locations?: Location[];
  onStep: (delta: number, size?: string, variantId?: string) => void;
  onCount: (amount: number, told: CountTold) => void;
}) {
  const work = useCan("work");
  const { openItem } = useInventoryPopup();
  const category = getCategory(categories, item.category);
  // Raw stock cards leave out the 📍 tag (Harel, 2026-11-02).
  const rawStock = item.sheet || category?.group === "consumables";
  const needed = neededFor(item, view);
  const gap = missing(item, view);
  const tinted = standingTint(item, view);
  const variants = item.variants?.length ? item.variants : null;
  const color = condition && !variants ? conditionColor(condition.color) : undefined;
  const size = cardSize(category, item);
  const picture = item.thumbUrl ?? category?.imageUrl ?? null;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const [movingLocation, startLocation] = useTransition();
  const variantStep = useVariantStep(item, conditions, onStep);

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => openItem(item.id, item)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && openItem(item.id, item)}
      aria-label={`Open ${item.name}`}
      className="card-interactive group flex w-full max-w-full min-w-0 overflow-hidden cursor-pointer flex-col border-l-4 text-sm"
      data-item={item.id}
      data-new={glow}
      style={{ ...tinted, ...(color && { borderLeftColor: color }) }}
    >
      {onToggleSelect && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect();
          }}
          aria-pressed={!!selected}
          aria-label={selected ? `Deselect ${item.name}` : `Select ${item.name}`}
          className={`absolute inset-0 z-20 flex cursor-pointer items-start justify-end rounded-[inherit] p-2 active:scale-[0.98] ${selected ? "ring-2 ring-sky-400" : ""}`}
        >
          <CheckBadge checked={!!selected} />
        </button>
      )}
      <div className="thumb-well relative flex aspect-[4/3] items-center justify-center">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={picture} alt="" loading="lazy" className={`h-full w-full object-contain p-3 ${item.thumbUrl ? "" : "opacity-60"}`} />
        ) : (
          <span className="flex flex-col items-center gap-1 text-subtle">
            <Icon name="box" className="h-10 w-10" />
            <span className="text-[0.6875rem]">{category?.label}</span>
          </span>
        )}
        {item.note && <NoteCloud note={item.note} raised />}
      </div>
      <div className="card-overlay absolute top-2 left-2 flex max-w-[60%] flex-wrap gap-1">
        {category && !hideCategory && (
          <Link href={`/inventory/c/${category.id}`} onClick={stop} className="truncate rounded-full bg-[#111318]/85 px-2 py-0.5 text-[0.6875rem] font-semibold text-white hover:bg-accent">
            {category.label}
          </Link>
        )}
        {variants ? (
          <VariantDots variants={variants} conditions={conditions ?? []} />
        ) : condition && (
          <Link
            href={`/inventory/condition/${condition.id}`}
            onClick={stop}
            className="rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold hover:brightness-110"
            style={{ background: color, color: textOn(color!) }}
          >
            {condition.label}
          </Link>
        )}
        {!hideSeason && !item.station && <SeasonTag itemId={item.id} tag={item.seasonTag} />}
        {item.lent && <LentTag lent={item.lent} sheet={item.sheet} />}
        {item.borrowed && <LentTag lent={item.borrowed} sheet={item.sheet} borrowed />}
      </div>
      <div className="card-overlay absolute top-2 right-2 flex max-w-[38%] flex-col items-end gap-1">
        {(gap > 0 || item.openOrder) && <CartButton item={item} gap={gap} />}
        {rawStock || !location ? null : locations ? (
          // The map icon flies to the item's drawer on the shop map (Harel, 2026-11-14); from there
          // a team member moves it, anyone shows everything in that place.
          <span onClick={stop} className="rounded-full border border-line bg-surface/90 backdrop-blur-md">
            <FindButton
              places={locations}
              placeId={location.id}
              onFilter={(id) => pushQuery({ loc: id })}
              footer={(close) =>
                work ? (
                  <LocationPicker
                    locations={locations}
                    value={item.locationId ?? location.id}
                    onChange={(id) => {
                      close();
                      startLocation(async () => {
                        const r = await safeAction(() => setItemLocation(item.id, id));
                        if (r.error) toast(r.error, true);
                      });
                    }}
                    disabled={movingLocation}
                    ariaLabel="Move to another place"
                    className="btn min-h-9 text-xs active:scale-[0.98]"
                  >
                    Move to another place
                  </LocationPicker>
                ) : null
              }
            />
          </span>
        ) : (
          // Filters the page to this place in place.
          <button
            type="button"
            aria-label="Show everything in this place"
            title="Show everything in this place"
            onClick={(e) => {
              stop(e);
              pushQuery({ loc: location.id });
            }}
            className="press flex h-7 w-7 items-center pointer-coarse:h-9 pointer-coarse:w-9 justify-center rounded-full border border-line bg-surface/90 text-accent backdrop-blur-md active:scale-[0.98]"
          >
            <Icon name="map" className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* As tall as the − / + buttons even without them (no team), or the name slides up under the picture. */}
      <div className="card-overlay -mt-12 flex min-h-13 items-center justify-between gap-2 px-2 pb-2" onClick={stop}>
        {onLendStep ? (
          <LendStepper item={item} count={lendCount ?? 0} onStep={onLendStep} borrow={borrow} />
        ) : item.station ? (
          // A PC station: its PCs are added and deleted in its window (Harel, 2026-11-20).
          <span className="z-10 mx-auto rounded-full bg-[#111318]/80 px-2.5 py-1 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums">
            {item.inStock} {item.inStock === 1 ? "PC" : "PCs"}
          </span>
        ) : (<>
        {variantStep.chooser}
        {work && (<StepButton
          step={-1}
          size="lg"
          onClick={(e) => variantStep.step(-1, e)}
          disabled={item.sheet ? item.inStock <= 0 : item.inStock < 1}
          className="z-10"
          label={item.sheet && isSheetGoods(category?.label ?? item.name) ? "One sheet less" : "One less"}
        />)}
        {/* The count is the biggest thing on the card (2026-12-30): its number keeps its size whatever the card
            size slider does to the rest of the row (FULL_SIZE), short ones wear a rose ring. It stays short enough
            for the row's smallest height, so the card is as tall as before. */}
        <span className={`z-10 flex items-center gap-1 rounded-full bg-[#111318]/80 px-2.5 py-1 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums ${gap > 0 ? "ring-2 ring-rose-400" : ""}`}>
          <span className={`font-sans text-lg leading-none font-bold ${gap > 0 ? "text-rose-300" : ""}`} style={FULL_SIZE}>
            <CountBox item={item} onCount={onCount} />
          </span>
          {needed != null && <span className="text-white/70">/ {formatStock(needed, item.sheet)}</span>}
          {item.sheet && <PieceStepper item={item} onStep={onStep} />}
        </span>
        {work && (<StepButton
          step={1}
          size="lg"
          onClick={(e) => variantStep.step(1, e)}
          className="z-10"
          label={item.sheet && isSheetGoods(category?.label ?? item.name) ? "One sheet more" : "One more"}
        />)}
        </>)}
      </div>

      <div className="flex min-w-0 flex-col gap-1.5 p-3 pt-2">
        {size && <span translate="no" className="text-xl leading-tight font-bold break-words text-fg tabular-nums">{size}</span>}
        <div className="flex min-w-0 items-start justify-between gap-2">
          <ProductName item={item} wrap className="text-[1.0625rem] leading-snug font-semibold" />
          {/* − only changes the count; Take also says who for, so orders and systems stay right (Harel, 2027-01-01). */}
          {!onLendStep && !onToggleSelect && <TakeButton item={item} className="btn h-8 shrink-0 px-3 text-xs active:scale-[0.98] pointer-coarse:h-9" />}
        </div>
        {/* No vendor tag (Harel, 2026-12-27): the name's link and the item's window say where it's from. */}
        {item.price != null && !hidePrice && (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[0.6875rem]">
            <ItemPrice price={item.price} />
          </div>
        )}
      </div>
    </div>
  );
});

// How many are out on lends to other teams; it opens that lend on the Lending page (Harel, 2026-12-04).
// `borrowed`: how many of the shelf's are another team's, amber (Lend to us, Harel 2026-12-17).
// `onOpen`: the item window closes as it goes.
export function LentTag({
  lent,
  sheet,
  borrowed = false,
  className = "",
  onOpen,
}: {
  lent: { count: number; lendId: string };
  sheet: boolean;
  borrowed?: boolean;
  className?: string;
  onOpen?: () => void;
}) {
  return (
    <Link
      href={`/inventory/lending?open=${lent.lendId}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen?.();
      }}
      title={borrowed ? "Lent to us by another team: open it" : "Out on a lend to another team: open it"}
      className={`rounded-full font-semibold whitespace-nowrap ${borrowed ? "bg-amber-400 text-amber-950 hover:bg-amber-300" : "bg-violet-600 text-white hover:bg-violet-500"} ${className || "px-2 py-0.5 text-[0.6875rem]"}`}
    >
      {formatStock(lent.count, sheet)} {borrowed ? "borrowed" : "lent"}
    </Link>
  );
}

// Lend to team's counter on a card: + picks one more (to what's on the shelf), − one less; the −
// shows once one is picked (Harel, 2026-12-04). Above the card's select layer. Lend to us (`borrow`):
// no ceiling, the count is how many they lend us.
const canLend = (item: Item, borrow: boolean) => !item.sheet && !item.station && (borrow || item.inStock >= 1);
function LendStepper({ item, count, onStep, borrow }: { item: Item; count: number; onStep: (delta: -1 | 1) => void; borrow: boolean }) {
  const max = Math.floor(item.inStock);
  if (!canLend(item, borrow))
    return (
      <span className="z-30 mx-auto rounded-full bg-[#111318]/80 px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-white/80">
        {item.sheet || item.station ? (borrow ? "Can't be borrowed" : "Can't be lent") : "None on the shelf"}
      </span>
    );
  if (borrow)
    return (
      <>
        {count > 0 ? <StepButton step={-1} size="lg" className="relative z-30" label="One less" onClick={() => onStep(-1)} /> : <span className="h-11 w-11" />}
        <span className="relative z-30 rounded-full bg-[#111318]/80 px-2.5 py-1 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums">
          {count > 0 ? <span className="text-amber-300">+{count}</span> : `${max} on shelf`}
        </span>
        <StepButton step={1} size="lg" className="relative z-30" label="One more" onClick={() => onStep(1)} />
      </>
    );
  return (
    <>
      {count > 0 ? <StepButton step={-1} size="lg" className="relative z-30" label="Lend one less" onClick={() => onStep(-1)} /> : <span className="h-11 w-11" />}
      <span className="relative z-30 rounded-full bg-[#111318]/80 px-2.5 py-1 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums">
        {count > 0 ? (
          <>
            <span className="text-violet-300">{count}</span>
            <span className="text-white/70"> / {max}</span>
          </>
        ) : (
          `${max} on shelf`
        )}
      </span>
      <StepButton step={1} size="lg" className="relative z-30" label="Lend one more" disabled={count >= max} onClick={() => onStep(1)} />
    </>
  );
}

// An item's price for one, in dollars or shekels, with the same $ / ₪ switch as the COTS cards
// (one switch for every price in this browser).
export function ItemPrice({ price, suffix = "" }: { price: number; suffix?: string }) {
  const currency = useCurrency();
  return (
    <span className="inline-flex items-center gap-1">
      <span className="font-mono font-semibold text-ok tabular-nums">
        {formatPrice(price, currency)}
        {suffix}
      </span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setCurrency(currency === "usd" ? "ils" : "usd");
        }}
        className="press rounded-full border border-line-strong px-1.5 text-[0.6875rem] font-semibold text-muted hover:border-emerald-500/60 hover:text-emerald-500 active:scale-[0.98]"
        aria-label={currency === "usd" ? "Show in shekels" : "Show in dollars"}
        title={currency === "usd" ? "Show in shekels" : "Show in dollars"}
      >
        {currency === "usd" ? "₪" : "$"}
      </button>
    </span>
  );
}

// The cart on a card's picture. Short with nothing on order: sends what's missing to Released.
// On order: orange, and opens that COTS card.
// In the item window, `onLeave` closes it on the way to COTS and `onSent` reloads it.
export function CartButton({ item, gap, onLeave, onSent }: { item: Item; gap: number; onLeave?: () => void; onSent?: () => void }) {
  const work = useCan("work");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const order = item.openOrder;
  const label = order ? `${order.status}: open it on the COTS page` : `Send ${formatStock(gap, false)} to Released`;
  if (!order && !work) return null;
  return (
    <button
      type="button"
      disabled={pending}
      onClick={(e) => {
        e.stopPropagation();
        if (order) {
          onLeave?.();
          return router.push(orderHref(order));
        }
        start(async () => {
          setError(null);
          const r = await safeAction(() => sendItemToReleased(item.id));
          if (r.error) setError(r.error);
          else {
            toast(`Sent to orders: ${item.name}`);
            onSent?.();
          }
        });
      }}
      title={error ?? label}
      aria-label={label}
      className={`press flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur-md transition-colors duration-150 active:scale-[0.98] disabled:opacity-60 ${
        order ? "border-amber-300 bg-amber-500 text-white hover:bg-amber-400" : error ? "border-rose-400 bg-rose-500/80 text-white" : "border-white/40 bg-[#0D111A]/60 text-white hover:border-sky-400/60 hover:text-sky-300"
      }`}
    >
      <Icon name="cart" className={`h-4.5 w-4.5 ${pending ? "animate-pulse" : ""}`} />
    </button>
  );
}

// The count on a card or in the item window: tap it to type the real count. Saving moves the
// stock by the difference (a "Counted" move), so the history shows "Set to 12 (was 9)".
// What's typed is what's in the drawer (Harel, 2026-12-29): the systems' units that left it are added, so
// the box opens with the drawer's number and says how many more are with systems. Another number than
// that asks which of theirs are among the counted ones (CountQuestion.tsx; Harel, 2026-12-31).
// An item with variants shows its total read-only: each variant is counted in the item window, as
// a typed total would land on one of them (audit 2026-11-25, INV-7). There `held` says what of the
// systems' units this variant has: `adds` = they're counted in it, so its count is the one that asks.
export type HeldHere = { units: HeldUnits[]; adds: boolean; pick?: HeldPick };
export function CountBox({
  item,
  onCount,
  big = false,
  held: here,
}: {
  item: Pick<Item, "inStock" | "sheet"> & { variants?: unknown[]; usage?: Item["usage"] };
  onCount: (amount: number, told: CountTold) => void;
  big?: boolean;
  held?: HeldHere;
}) {
  const work = useCan("work");
  const [text, setText] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const units = here?.units ?? (item.variants?.length ? [] : heldUnits(item));
  const held = here && !here.adds ? 0 : elsewhere(units);
  const shelf = Math.max(item.inStock - held, 0);
  const done = async () => {
    const n = text === null ? null : parseStock(text, item.sheet);
    setText(null);
    // Only looked at, or just what was expected: nothing to save, nothing to ask.
    if (!typed || n == null || n < 0 || Math.abs(n + held - item.inStock) <= 1e-9) return;
    const told = units.length && here?.adds !== false ? await askHeld(n, units, here?.pick) : { answer: {} };
    if (told) onCount(n, told);
  };
  if (!work || item.variants?.length)
    return (
      <span className={big ? "text-3xl sm:text-4xl" : ""} title={item.variants?.length ? "Count each variant in the item window" : undefined}>
        {formatStock(item.inStock, item.sheet)}
      </span>
    );
  if (text === null)
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setTyped(false);
          setText(formatStockExact(shelf, item.sheet));
        }}
        className={`rounded px-0.5 underline decoration-dotted decoration-white/40 underline-offset-4 hover:decoration-current ${big ? "text-3xl sm:text-4xl" : ""}`}
        title={held ? `${shelf} in the drawer, ${held} with systems. Tap to type what's in the drawer` : "Type the real count"}
        aria-label="Type the real count"
      >
        {formatStock(item.inStock, item.sheet)}
      </button>
    );
  const box = (
    <input
      autoFocus
      value={text}
      inputMode={item.sheet ? "text" : "decimal"}
      onClick={(e) => e.stopPropagation()}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setTyped(true);
        setText(e.target.value);
      }}
      onBlur={() => void done()}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault(); // or the question's Save takes this same press
          void done();
        }
        if (e.key === "Escape") setText(null);
      }}
      aria-label="Real count"
      className={`rounded bg-surface px-1 text-center text-fg ring-1 ring-sky-400/60 outline-none ${big ? "w-28 text-3xl sm:text-4xl" : held ? "w-10" : "w-14"}`}
    />
  );
  if (!held) return box;
  return (
    <span className="inline-flex items-center gap-1">
      {box}
      <span className={`font-sans font-normal whitespace-nowrap opacity-80 ${big ? "text-xs" : "text-[0.625rem]"}`}>{big ? `+ ${held} with systems` : `+${held}`}</span>
    </span>
  );
}

// A fraction item's pieces: every size it has (presets and custom ones) with how many are on the
// shelf, − takes one, + adds one; a new length or plate size adds one piece of it.
export function PieceStepper({ item, onStep }: { item: Pick<Item, "inStock" | "pieces" | "specs" | "name" | "category">; onStep: (delta: number, size?: string) => void }) {
  const work = useCan("work");
  if (!work) return null;
  const stocked = { ...item, sheet: true };
  const base = pieceBase(item.specs, item.name, item.category);
  const rows = sortedRows(pieceRows(item.inStock, item.pieces, base), base);
  return (
    <Popover
      hideCaret
      align="right"
      // Bigger on phones so it opens on the first tap in the shop (Harel, 2026-11-05).
      triggerClassName="ml-1 rounded-full bg-white/20 px-1.5 text-[0.625rem] hover:bg-white/30 pointer-coarse:min-h-9 pointer-coarse:px-3 pointer-coarse:text-xs pointer-coarse:font-semibold"
      panelClassName="ring-1 ring-white/15 shadow-lg"
      trigger={<span>pieces ▾</span>}
    >
      {(close) => (
        <div className="flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 divide-y divide-line overflow-y-auto p-1 text-sm">
            {rows.map((row) => {
              const label = pieceLabel(row.size, base);
              const ratio = pieceRatio(row.size, base);
              return (
                <div key={row.size} className="flex items-center gap-2 py-1">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-mono font-semibold tabular-nums">{label.primary}</span>
                    {label.sub && <span className="ml-1.5 text-xs text-muted">{label.sub}</span>}
                  </span>
                  <span className={`font-mono text-xs font-semibold tabular-nums ${row.count ? "text-accent" : "text-subtle"}`}>×{row.count}</span>
                  <StepButton
                    step={-1}
                    size="md"
                    disabled={!canTakePiece(stocked, row.size)}
                    onClick={() => {
                      onStep(-ratio, row.size);
                      close();
                    }}
                    label={`Take ${label.primary}`}
                  />
                  <StepButton
                    step={1}
                    size="md"
                    onClick={() => {
                      onStep(ratio, row.size);
                      close();
                    }}
                    label={`Add ${label.primary}`}
                  />
                </div>
              );
            })}
          </div>
          <NewSize
            base={base}
            label="+ New size"
            onAdd={(size) => {
              onStep(pieceRatio(size, base), size);
              close();
            }}
          />
        </div>
      )}
    </Popover>
  );
}

// A new piece size typed in: a length in mm for tubes and shafts, X × Y for plates. Items with no
// length or sheet size (filament) keep the preset fractions only.
export function NewSize({ base, label, onAdd, bare = false }: { base: PieceBase; label: string; onAdd: (size: string) => void; bare?: boolean }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  if (base.kind === "none") return null;
  const size = parseSize(base.kind === "xy" ? `${a}x${b}` : a, base);
  const add = () => {
    if (!size) return;
    onAdd(size);
    setA("");
    setB("");
  };
  const box = "h-8 min-w-0 pointer-coarse:h-10 rounded-md border border-line bg-raised px-2 font-mono text-sm tabular-nums outline-none focus:border-sky-400/60";
  const keys = (e: React.KeyboardEvent) => e.key === "Enter" && add();
  return (
    <div className={`flex items-center gap-1.5 ${bare ? "" : "border-t border-line p-1 pt-2"}`} onClick={(e) => e.stopPropagation()}>
      <span className="shrink-0 text-xs font-semibold text-subtle">{label}</span>
      {base.kind === "xy" ? (
        <>
          <input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={keys} inputMode="numeric" placeholder="X" aria-label="Width (mm)" className={`${box} w-14`} />
          <span className="text-subtle">×</span>
          <input value={b} onChange={(e) => setB(e.target.value)} onKeyDown={keys} inputMode="numeric" placeholder="Y" aria-label="Length (mm)" className={`${box} w-14`} />
        </>
      ) : (
        <input value={a} onChange={(e) => setA(e.target.value)} onKeyDown={keys} inputMode="numeric" placeholder="Length (mm)" aria-label="Length (mm)" className={`${box} w-24 flex-1`} />
      )}
      <button type="button" disabled={!size} onClick={add} className="press h-8 shrink-0 pointer-coarse:h-10 rounded-md bg-sky-500 px-2.5 text-xs font-semibold text-white hover:bg-sky-400 active:scale-[0.98] disabled:opacity-40">
        Add
      </button>
    </div>
  );
}

export function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
