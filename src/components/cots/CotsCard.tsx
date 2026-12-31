"use client";

import { useOptimistic, useState, useTransition } from "react";
import { COTS_IN_STOCK, COTS_ORDERED, COTS_RELEASED, ORDER_STATUSES, getCotsStatus } from "@/config/cots";
import { Dialog } from "@/components/Dialog";
import { statusTint } from "@/components/ui/statusTint";
import { useBom } from "@/components/bom/BomContext";
import { CardSuggest, useReviewWaiting } from "@/components/bom/CardSuggest";
import { CardQa } from "@/components/qa/CardQa";
import { EditMenu, MergedBadge, NoteCloud, ThumbStatus, isCardBodyClick } from "@/components/bom/PartCard";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { QuantityField, StatusField, TypeBadge, TypeField, type SaveFn } from "@/components/bom/fields";
import { AssemblyChips, SparePill, TakenTag } from "@/components/bom/AssemblyTags";
import { textOn } from "@/components/bom/options";
import { Popover } from "@/components/bom/Popover";
import { itemOfPart, partIds, partPicture, partTitle, type CardPart } from "@/components/bom/types";
import { ItemName } from "@/components/bom/ItemName";
import { VersionTag } from "@/components/versions/VersionTag";
import { useCan, useManage } from "@/components/shell/ModeContext";
import { CheckBadge } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { cotsTotal, orderTotal, siteOf } from "@/lib/cots";
import { formatStock } from "@/lib/inventory/stock";
import { orderStatus } from "@/lib/status";
import { stepShelfStock } from "@/app/(app)/inventory/actions";
import { toast } from "@/components/ui/Toaster";
import { LinkTag, ShelfCoversPrompt, ShelfPill } from "./ShelfPill";
import { OrderCollage, OrderMergedTag, OrderNameEdit, type OrderLine } from "./OrderName";
import { formatPrice, setCurrency, useCurrency } from "./currency";
import { OrderAmount, type AmountProps } from "./OrderAmount";
import { RemovedButtons, RemovedTag, type RemovedProps } from "./RemovedLine";
import { safeAction } from "@/lib/safeAction";

// A COTS part's card, on every page, washed in its status colour: the light-blue name opens its
// inventory item (ItemName), or on the order pages and with no item links to the product page (a
// dropdown when there are several), a small pencil edits the name, links and
// price, the thumbnail (light green: bought) opens the part's place in the robot, red − / green +
// count how many are in stock (reaching the quantity sets In Stock), and the price sits right of
// the status with a $ / ₪ switch. No download, material or process: the part is bought, not made.
// On the Order List (`variant="order"`) the card is pared down to the name, the quantity, the price
// and a big status button. A part the Order List sent back carries a red tag with the reason.
// On Released (`origin`) the count is the whole shelf against the item's whole need ("7 / 20 on
// shelf"); the order pages show no Inventory / General / Robot tag (Harel, 2026-11-24). A part with no picture of its own shows its item's.
// An item Inventory sent to orders (`restock`) shows as the item itself (Harel, 2026-11-24): its
// picture, name and shelf stock, no COTS-part tags, and a ⋮ (`menu`: Change name, Add / Change link, Remove from orders). On the
// order pages `amount` is the bright amount to order, typed right on the card.
export function CotsCard({
  part,
  save,
  showSystem = false,
  highlightSystem = false,
  selected,
  onToggleSelect,
  style,
  variant = "default",
  struck = false,
  group,
  shelfOnThumb = false,
  origin,
  onOpen,
  line,
  amount,
  menu,
  removed,
}: {
  part: CardPart;
  save: SaveFn;
  showSystem?: boolean;
  highlightSystem?: boolean; // one system's part inside an opened group: its system stands out
  selected?: boolean;
  onToggleSelect?: () => void;
  style?: React.CSSProperties;
  variant?: "default" | "order";
  struck?: boolean; // marked In Stock on this visit: crossed out until the page is left
  group?: { systems: number; onOpen: () => void }; // the same part from several systems: a click opens it
  fabCounter?: boolean;
  onCheck?: () => void;
  // On the COTS page the inventory tag sits on the thumbnail, so every card is the same height.
  shelfOnThumb?: boolean;
  origin?: "General" | "Robot";
  // On the COTS pages a click opens the linked inventory item's window instead of the part's.
  onOpen?: () => void;
  // On the order pages: the order line's name (its own, the item's or the part's), its rename
  // pencil on Released, and a merged line's tag and pictures (Harel, 2026-11-20).
  line?: OrderLine;
  amount?: AmountProps;
  menu?: React.ReactNode; // an inventory item's ⋮ (ItemOrderMenu), top right of the picture
  removed?: RemovedProps; // CAD removed the part while it was on order
}) {
  const edit = useManage();
  const work = useCan("work");
  const classify = useCan("classify");
  const { versions } = useBom();
  const showDetails = usePartDetails(part, save);
  const order = variant === "order";
  const asItem = part.restock;
  // A suggestion waiting in To Review (type, material, inventory link) gets ✓ / ✕ first, like a
  // made part's card; − / + and "In Stock?" only once it's approved (Harel, 2026-11-21).
  const waiting = useReviewWaiting(part) && !order;
  const links = part.cotsLinks ?? [];
  const title = line?.title ?? partTitle(part);
  // Its order status: an arrived part waiting for CAD's QA is still In Stock here.
  const status = orderStatus(part);
  const sentBack = status === COTS_RELEASED && part.cotsSentBack;
  // A part linked to an inventory item counts on the item's shelf: − / + move the item's stock
  // and the count shows how much of the part the shelf covers. Otherwise the part keeps its own.
  const [shelf, stepShelf] = useOptimistic(part.shelf ?? null, (s, d: number) =>
    s && { ...s, inStock: Math.max(0, s.inStock + d), covered: Math.min(part.quantity, Math.max(0, s.covered + d)) },
  );
  const [, startShelf] = useTransition();
  const onShelf = !!shelf && !shelf.sheet;
  // A suggested item shows as the Link tag on the thumbnail (the pill only for those who can't link).
  const hasShelfTag = !asItem && (!!shelf || (!work && !!part.shelfSuggestion));
  const stock = onShelf ? shelf.covered : (part.stockCount ?? 0);
  const addStock = (d: number) => {
    if (onShelf) {
      startShelf(async () => {
        stepShelf(d);
        // The optimistic count goes back by itself when the transition ends; say why.
        const r = await safeAction(() => stepShelfStock(part.memberIds ?? [part.id], d));
        if (r.error) toast(`Couldn't change the stock: ${r.error}`, true);
      });
      return;
    }
    // One more (or one less) from the saved count, so two people receiving the same order both count.
    const next = Math.max(0, stock + d);
    // Enough on the shelf: the part is in stock.
    // Counted on the shelf: it was there already, so no QA (Harel, 2026-11-20).
    save(next >= Math.max(part.quantity, 1) && status !== COTS_IN_STOCK ? { add: { stockCount: d }, status: COTS_IN_STOCK, fromStock: true } : { add: { stockCount: d } });
  };
  // A click anywhere but the card's own controls (and their popovers) opens it: a grouped card
  // shows each system's part, any other card the part's details window.
  const onCardClick = (e: React.MouseEvent) => {
    if (onToggleSelect || !isCardBodyClick(e)) return;
    if (group) group.onOpen();
    else if (onOpen) onOpen();
    else showDetails();
  };
  // On the BOM a linked part is its item, picture and all; the order pages keep their own.
  const item = line ? null : itemOfPart(part);
  const picture = item ? partPicture(part) : orderPicture(part);
  const thumb = picture ? (
    // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
    <img src={picture} alt="" loading="lazy" className={`h-full w-full object-contain p-3 ${dimPicture(part) ? "opacity-60" : ""}`} />
  ) : (
    <span className="text-xs text-muted">{asItem ? "No picture" : part.isManual ? "Manual part" : "No thumbnail yet"}</span>
  );
  // Released: the whole shelf against the item's whole need.
  const wholeShelf = !!origin && onShelf;
  const itemStock = asItem && shelf ? `${formatStock(shelf.inStock, shelf.sheet)} in stock${shelf.total > 0 ? ` · need ${formatStock(shelf.total, shelf.sheet)}` : ""}` : null;
  // The card's own − / +: not on orders, a suggestion that waits, or sheets counted by size.
  const counts = work && !order && !waiting && (!asItem || (!!shelf && !shelf.sheet));

  return (
    <div
      id={`part-${part.id}`}
      data-selected={!!selected}
      data-part={partIds(part)}
      style={style ?? statusTint(status)}
      onClick={onCardClick}
      className={`card-interactive group flex scroll-mt-20 cursor-pointer flex-col text-sm target:border-accent target:ring-2 target:ring-accent ${
        group || part.spareOf ? "ring-2 ring-amber-400/70 ring-offset-2 ring-offset-ink" : ""
      } ${struck ? "opacity-60" : ""}`}
    >
      {onToggleSelect && (
        <button
          type="button"
          onClick={onToggleSelect}
          aria-pressed={selected}
          aria-label={selected ? `Deselect ${title}` : `Select ${title}`}
          className="absolute inset-0 z-20 flex cursor-pointer items-start justify-end p-2"
        >
          <CheckBadge checked={!!selected} />
        </button>
      )}

      <div className="thumb-well thumb-cots relative flex aspect-[4/3] items-center justify-center">
        <div className="flex h-full w-full items-center justify-center">{line?.merged ? <OrderCollage thumbs={line.merged.thumbs} /> : thumb}</div>
        <div className="absolute top-2 left-2 flex max-w-[60%] flex-wrap items-center gap-1">
          {/* The order pages: the amount to order leads, typed right here (Harel, 2026-11-24). */}
          {amount && <OrderAmount {...amount} />}
          {!asItem && (
            <span className={`rounded-full bg-[#111318]/85 font-bold text-white tabular-nums ${order ? "px-3 py-1 text-base" : "px-2 py-0.5 text-[0.6875rem]"}`}>
              {work && !order && !amount ? <QuantityField part={part} save={save} /> : `×${part.quantity}`}
            </span>
          )}
          {/* Every card on the COTS pages is COTS: the tag only shows on a BOM page. */}
          {!order && !shelfOnThumb && (classify ? <TypeField part={part} save={save} badge /> : <TypeBadge part={part} />)}
          {!group && <MergedBadge part={part} />}
          {line?.merged && <OrderMergedTag count={line.merged.count} />}
        </div>
        <div className="absolute top-2 right-2 flex max-w-[55%] flex-col items-end gap-1">
          {menu}
          {group && !line?.merged && (
            <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-950 shadow-sm" title="Click to see each system's part">
              ⧉ {group.systems} systems
            </span>
          )}
          {!order && !asItem && !(waiting && part.shelfSuggestion?.pending) && <LinkTag part={part} save={save} />}
          {!order && !shelfOnThumb && !onToggleSelect && <CardQa part={part} save={save} />}
          {sentBack && (
            <span className="max-w-full truncate rounded-md bg-rose-600 px-2 py-0.5 text-[0.6875rem] font-bold text-white shadow-md" title={`Sent back: ${part.cotsSentBack}`}>
              ↩ {part.cotsSentBack}
            </span>
          )}
        </div>
        {part.note && <NoteCloud note={part.note} raised={!order} />}
        {!struck && !waiting && <ShelfCoversPrompt part={part} shelf={shelf} save={save} cloud={sentBack ? "top-11" : "top-4"} />}
        {shelfOnThumb && hasShelfTag && !(wholeShelf && shelf) && (
          <div className={`absolute flex max-w-[90%] rounded-full bg-surface/90 shadow-sm backdrop-blur-md ${order ? "bottom-2 left-2" : "bottom-12 left-1/2 -translate-x-1/2"}`}>
            <ShelfPill part={part} shelf={shelf} save={save} />
          </div>
        )}
        {versions && (
          <div className={`absolute ${order ? "right-2 bottom-2" : "bottom-11 left-1/2 -translate-x-1/2"}`}>
            <VersionTag partId={part.id} tags={versions} manual={part.isManual} />
          </div>
        )}
        {/* The status between − and + (Harel, 2026-12-27); an order card's is a button of its own below. */}
        {!order && (
          <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-1.5">
            {counts && (
              <button
                type="button"
                onClick={() => addStock(-1)}
                disabled={onShelf ? shelf.inStock === 0 : stock === 0}
                className="press count-btn flex items-center justify-center rounded-md bg-rose-500 text-white shadow-sm hover:bg-rose-400 disabled:opacity-30"
                aria-label={asItem ? "One less on the shelf" : "One less in stock"}
              >
                −
              </button>
            )}
            <ThumbStatus>
              <StatusField part={part} save={save} />
            </ThumbStatus>
            {counts && (
              <button
                type="button"
                onClick={() => addStock(1)}
                className="press count-btn flex items-center justify-center rounded-md bg-emerald-500 text-white shadow-sm hover:bg-emerald-400"
                aria-label={asItem ? "One more on the shelf" : "One more in stock"}
              >
                +
              </button>
            )}
            {waiting && <CardSuggest part={part} />}
          </div>
        )}
        {order && asItem && shelf && (
          <span
            className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full bg-[#111318]/80 px-2.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap text-white tabular-nums"
            title={`${shelf.itemName}: on the shelf / needed`}
          >
            {itemStock}
          </span>
        )}
      </div>

      <div className={`flex min-w-0 flex-col ${order ? "gap-3 p-3" : "gap-1.5 px-2.5 py-2"}`}>
        <div className="flex min-w-0 items-center gap-1">
          <div dir="auto" className={`min-w-0 flex-1 truncate font-semibold ${order ? "text-base" : ""} ${struck ? "line-through decoration-2" : ""}`} title={title}>
            {item ? (
              <ItemName item={item} />
            ) : links[0] ? (
              <a
                href={links[0].url}
                target="_blank"
                rel="noreferrer"
                className="text-info underline-offset-2 hover:underline"
                title={`Open on ${siteOf(links[0])}`}
              >
                {title}
              </a>
            ) : (
              <span className="text-fg">{title}</span>
            )}
          </div>
          {!order && !waiting && !asItem && (
            <span
              className="shrink-0 font-mono text-xs font-semibold text-fg tabular-nums"
              title={onShelf ? (wholeShelf ? `${shelf.itemName} on the shelf / everything needed` : `Covered by ${shelf.itemName} on the shelf`) : "In stock"}
            >
              {wholeShelf ? `${formatStock(shelf.inStock)}/${formatStock(shelf.total || part.quantity)}` : `${stock}/${part.quantity}`}
            </span>
          )}
          {line && !menu && <OrderNameEdit line={line} />}
          {!item && links.length > 1 && <LinksMenu links={links} />}
          {edit && !order && !group && !asItem && <EditMenu part={part} />}
        </div>
        {showSystem &&
          (highlightSystem ? (
            <div className="-mt-1 self-start truncate rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950">{part.systemName}</div>
          ) : (
            <div className="-mt-1.5 truncate text-xs text-subtle">{part.systemName}</div>
          ))}

        {removed && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <RemovedTag />
            <RemovedButtons removed={removed} />
          </div>
        )}

        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 empty:hidden">
          {order && <div className="flex min-w-0 max-w-full grow"><OrderStatusButton part={part} save={save} /></div>}
          {!order && itemStock && <span className="font-mono text-xs font-semibold text-fg tabular-nums" title="On the shelf / needed">{itemStock}</span>}
          <TakenTag part={part} save={save} />
          {/* Prices only on the order pages, never on the BOM (Harel, 2026-12-27). */}
          {(order || shelfOnThumb) && <Price part={part} big={order} amount={amount?.value} />}
        </div>
        {/* Spares and assembly (Harel, 2026-12-13): a spare copy's tag, or the part's own chips. */}
        {part.spareOf ? (
          <SparePill className="self-start" />
        ) : (
          !order && (
            <div className="flex min-w-0 flex-wrap items-center gap-1 empty:hidden">
              <AssemblyChips part={part} />
            </div>
          )
        )}

      </div>
    </div>
  );
}

// The other product pages, when a part is sold on more than one site.
function LinksMenu({ links }: { links: CardPart["cotsLinks"] }) {
  return (
    <Popover align="right" hideCaret triggerClassName="rounded p-0.5 text-subtle hover:text-accent" trigger={<Icon name="chevron" className="h-3.5 w-3.5 rotate-90" />}>
      {(close) => (
        <div className="space-y-0.5 text-sm">
          <div className="px-2 pb-1 text-[0.6875rem] font-semibold text-subtle">Where to buy</div>
          {links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" onClick={close} className="flex items-center justify-between gap-3 rounded px-2 py-1.5 hover:bg-raised">
              <span className="min-w-0 truncate font-medium text-fg">{siteOf(l)}</span>
              {l.priceUsd != null && <span className="shrink-0 font-mono text-[0.6875rem] text-ok tabular-nums">${l.priceUsd.toFixed(2)}</span>}
            </a>
          ))}
        </div>
      )}
    </Popover>
  );
}

// The part's price for the quantity needed, in green, with the $ / ₪ switch.
function Price({ part, big, amount }: { part: CardPart; big: boolean; amount?: number }) {
  const currency = useCurrency();
  // On the order pages: what the amount being ordered costs.
  const total = amount === undefined ? cotsTotal(part) : orderTotal(part, amount);
  return (
    <div className="ml-auto flex shrink-0 items-center gap-1.5">
      {total == null ? (
        <span className="text-xs whitespace-nowrap text-faint">No price yet</span>
      ) : (
        <span
          className={`font-mono font-bold text-ok tabular-nums ${big ? "text-lg sm:text-xl" : "text-sm sm:text-base"}`}
          title={(amount ?? part.quantity) > 1 ? `${formatPrice(part.unitPrice!, currency)} each` : undefined}
        >
          {formatPrice(total, currency)}
        </span>
      )}
      {total != null && (
        <button
          type="button"
          onClick={() => setCurrency(currency === "usd" ? "ils" : "usd")}
          className="press rounded-full border border-line-strong px-1.5 text-[0.6875rem] font-semibold text-muted hover:border-emerald-500/60 hover:text-emerald-500"
          aria-label={currency === "usd" ? "Show in shekels" : "Show in dollars"}
          title={currency === "usd" ? "Show in shekels" : "Show in dollars"}
        >
          {currency === "usd" ? "₪" : "$"}
        </button>
      )}
    </div>
  );
}

// What the Order List calls each status: there, "In Order List" reads "To order".
const ORDER_LABELS: Partial<Record<string, string>> = { [COTS_ORDERED]: "To order" };
export const orderLabel = (status: string) => ORDER_LABELS[status] ?? status;
const SEND_BACK_COLOR = "#9ca3af";

// The Order List's big status button: To order, Seen, In Route, In Stock, and a grey Send back that
// asks why and returns the part to Released. `compact` is the table's smaller version.
export function OrderStatusButton({ part, save, compact = false }: { part: CardPart; save: SaveFn; compact?: boolean }) {
  const status = orderStatus(part);
  const color = getCotsStatus(status)?.color ?? "#cbd5e1";
  const [sendingBack, setSendingBack] = useState(false);
  const [reason, setReason] = useState("");
  const locked = !useCan("work");
  const option = "press flex w-full items-center justify-center rounded-xl border-2 border-black/25 py-3 text-base font-bold shadow-sm";
  return (
    <>
      <Popover
        locked={locked}
        hideCaret
        triggerClassName={compact ? "" : "w-full"}
        trigger={
          <span
            className={`flex items-center justify-center gap-2 border-2 border-black/20 font-bold shadow-sm ${compact ? "rounded-full px-3 py-1 text-xs" : "w-full rounded-xl py-3 text-base"}`}
            style={{ background: color, color: textOn(color) }}
          >
            {orderLabel(status)}
            <span className="text-xs opacity-70">▾</span>
          </span>
        }
      >
        {(close) => (
          <div className="space-y-1.5 p-1">
            {ORDER_STATUSES.map((s) => {
              const c = getCotsStatus(s)!.color;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    if (s !== status) save({ status: s });
                    close();
                  }}
                  className={`${option} ${s === status ? "ring-2 ring-fg/50 ring-offset-1" : ""}`}
                  style={{ background: c, color: textOn(c) }}
                >
                  {orderLabel(s)}
                </button>
              );
            })}
            {/* One CAD removed has no Released to go back to: it's cancelled (RemovedLine). */}
            {!part.removedFromCadAt && <button
              type="button"
              onClick={() => {
                close();
                setReason("");
                setSendingBack(true);
              }}
              className={option}
              style={{ background: SEND_BACK_COLOR, color: textOn(SEND_BACK_COLOR) }}
            >
              ↩ Send back
            </button>}
          </div>
        )}
      </Popover>
      <Dialog open={sendingBack} onClose={() => setSendingBack(false)} title={`Send back ${partTitle(part)}`}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            save({ status: COTS_RELEASED, cotsSentBack: reason.trim() });
            setSendingBack(false);
          }}
        >
          <p className="text-sm text-muted">It goes back to Released with this note on it.</p>
          <textarea
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            placeholder="Why? e.g. wrong size, find a cheaper shop…"
            className="input"
            aria-label="Why it is sent back"
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setSendingBack(false)}>
              Cancel
            </button>
            <button className="btn-primary" disabled={!reason.trim()}>
              Send back
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

// An order card's or row's picture: the part's own, else its item's, else (order pages) the item's
// category picture, which shows fainter as on Inventory.
export const orderPicture = (p: CardPart) => (!p.isManual && p.thumbUrl) || p.shelf?.thumbUrl || null;
export const dimPicture = (p: CardPart) => !(!p.isManual && p.thumbUrl) && !!p.shelf?.categoryThumb;
