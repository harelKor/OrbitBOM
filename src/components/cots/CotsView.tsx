"use client";

import { shortDay } from "@/lib/dates";
import { useSearchParams } from "next/navigation";
import { lazy, Suspense, useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { BEFORE_IN_ROUTE, COTS_ARRIVED, COTS_IN_STOCK, COTS_ORDERED, COTS_RELEASED, IN_STOCK_SHOWN_DAYS, ORDER_STATUSES, getCotsStatus } from "@/config/cots";
import { CATEGORY_GROUPS, groupOf, isCategoryGroup, type CategoryGroupId } from "@/config/inventory";
import { addCotsFromItem, cancelRemovedOrder, clearInStock, mergeOrderRows, removeFromCotsCart, removeFromOrders, saveCotsCart, unmergeOrderRows, updateCotsParts } from "@/app/(app)/cots/actions";
import { BomProvider, useBom } from "@/components/bom/BomContext";
import { PartStage, type StageView } from "@/components/dashboard/PartStage";
import { AddBox } from "@/components/inventory/AddBox";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import type { Condition, InvCategory, Item, Location } from "@/components/inventory/types";
import { useCan, useManage, useMode } from "@/components/shell/ModeContext";
import { statusDenied } from "@/components/shell/mode";
import { useEscape } from "@/components/ui/useEscape";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
import { statusTint } from "@/components/ui/statusTint";
import { StatusField } from "@/components/bom/fields";
import { Thumb } from "@/components/bom/Thumb";
import { ownerPartId, partTitle, type CardPart } from "@/components/bom/types";
import { CategoryBoxes, pushQuery } from "@/components/ui/CategoryBoxes";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { ViewPicker } from "@/components/ui/ViewPicker";
import { MERGE_ITEMS_DIFFER, bomTitle, groupSameCots, moreNeeded, onOrderElsewhere, orderAmount, orderTitle, orderTotal, sameItemForMerge, siteOf, spreadCotsChanges, stockSize, withStockSize } from "@/lib/cots";
import { useMaterials } from "@/components/shell/MaterialColors";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { formatStock } from "@/lib/inventory/stock";
import { spreadArrived } from "@/lib/cotsArrival";
import { ArrivedLinesWindow, ArrivedWindow } from "./ArrivedWindow";
import type { GroupItem } from "@/lib/parts/bomGroups";
import { OrderAmount, type AmountProps } from "./OrderAmount";
import { RemovedButtons, RemovedTag, type RemovedProps } from "./RemovedLine";
import { StockKinds, kindsOf } from "./StockKinds";
import type { OrderLine } from "./OrderName";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { orderStatus } from "@/lib/status";
import type { CotsCart } from "@/lib/data/cotsCarts";
import { OpenBatchContext } from "@/components/fab/BatchCard";
import { CartButton, CartCard, CartStatus, cartTitle, PriceTotal, type CartLine } from "./CartCard";
import { CotsCard, dimPicture, orderPicture, OrderStatusButton } from "./CotsCard";
import { ItemOrderMenu } from "./ItemOrderMenu";
import { useArrivalHalo } from "@/components/shell/Arrivals";
import { arrivalPage } from "@/lib/seen";
import { PartList, PartListRow } from "@/components/bom/PartListRow";
import { Gradual } from "@/components/ui/Gradual";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { formatPrice, useCurrency } from "./currency";
import { SheetViewport } from "@/components/ui/SheetViewport";
import { Notice } from "@/components/ui/Notice";
import { Checkbox } from "@/components/ui/Checkbox";
import { safeAction } from "@/lib/safeAction";

// The camera and its readers load when it's opened.
const UnpackWindow = lazy(() => import("@/components/inventory/UnpackWindow").then((m) => ({ default: m.UnpackWindow })));

// robotId null: the General section (a card added on the COTS page for no robot).
export type CotsViewPart = CardPart & { robotId: string | null; robotName: string | null; cotsInStockAt: Date | null; cotsClearedAt: Date | null; category: string; raised?: number };
// The shelf, for Released's search box.
export type CotsShelf = { items: Item[]; categories: InvCategory[]; locations: Location[]; conditions: Condition[] };
type Edit = { id: string; changes: PartChanges };
// One card: a part, or the same part from several systems (members) shown with the total amount.
type Row = { key: string; part: CardPart; members: CardPart[] };
// Dragging cards between Released's robot sections and its In order list section.
const DRAG_TYPE = "application/x-orbit-cots";
type DragLoad = { ids: string[]; from: "list" | "ordered" };
type Place = { robotId: string | null; name: string };

const groupLabel = (id: CategoryGroupId) => CATEGORY_GROUPS.find((g) => g.id === id)!.label;
// Where a Released card came from: a robot's BOM (or a robot's section), or General.
const originOf = (p: CardPart): "General" | "Robot" => (p.systemId || (p as CotsViewPart).robotId ? "Robot" : "General");
const ORDERING = ORDER_STATUSES.filter((s) => s !== COTS_IN_STOCK) as string[];
// The Order List's top sections and status filters: Arrived parts get their own section instead.
const ORDER_FILTERS = ORDERING.filter((s) => s !== COTS_ARRIVED);
// The statuses the Status bar can set on the selected cards.
const BULK_STATUSES: string[] = [COTS_RELEASED, ...ORDER_STATUSES];
const SHOWN_MS = IN_STOCK_SHOWN_DAYS * 24 * 60 * 60 * 1000;
const NO_VENDOR = "No vendor";
const vendorOf = (p: CardPart) => (p.cotsLinks?.[0] ? siteOf(p.cotsLinks[0]) : NO_VENDOR);

function shelfOf(members: CardPart[]) {
  const first = members.find((m) => m.shelf)?.shelf;
  if (!first) return null;
  const same = members.filter((m) => m.shelf?.itemId === first.itemId);
  const sum = (k: "covered" | "coming" | "ownOrder") => same.reduce((n, m) => n + (m.shelf?.[k] ?? 0), 0);
  return { ...first, covered: sum("covered"), coming: sum("coming"), ownOrder: sum("ownOrder") };
}

// Not bought yet: Released, or on the Order List before In Route.
const NOT_BOUGHT: string[] = [COTS_RELEASED, ...BEFORE_IN_ROUTE];
// Units of the line's item that its other cards already order, shown beside its amount while it
// isn't bought yet, so the same units aren't bought twice (2026-12-30).
const elsewhereOf = (members: CardPart[]) => (members.every((m) => NOT_BOUGHT.includes(orderStatus(m))) ? onOrderElsewhere(shelfOf(members)) : 0);

// The COTS page's Released and Order List: compact filter boxes on top (the inventory's groups,
// then a group's categories, kept in ?group=&cat=), then a General section
// (parts that belong to no robot) and one section per robot, or one per vendor, as cards or a
// table. Released has a search box that adds shelf items or new products as cards, and Send to
// order; the Order List has status filters, and a part set In Stock there is crossed out and
// moves down to In stock once the page is left. The In stock sections show a part for a week after
// it arrived, or until its X. ?part=<id> (the cart on an Inventory card) scrolls to that card and
// makes it glow. On the Order List, Cart picks parts from one vendor and makes them a cart (or
// adds them to one of that vendor's), shown on top like a Shop Fab batch until none of its parts
// is left on the list; its cart button opens the vendor's site with them in its cart.
export function CotsView({
  list,
  parts,
  robots,
  categories,
  carts = [],
  shelf,
  seenAt = null,
}: {
  list: "released" | "order";
  parts: CotsViewPart[];
  robots: { id: string; name: string }[];
  categories: InvCategory[];
  carts?: CotsCart[];
  shelf?: CotsShelf;
  seenAt?: string | null; // when this member last opened this list, before this visit (src/lib/seen.ts)
}) {
  const edit = useManage();
  const work = useCan("work");
  // Cards that arrived in this list since this member's last visit glow until the first press
  // (Harel, 2026-11-05).
  const halo = useArrivalHalo(seenAt);
  const arrivedRow = (row: { members: CardPart[] }) =>
    row.members.some((m) => halo(m) && arrivalPage(m, null)?.page === (list === "released" ? "cots:released" : "cots:order"));
  const { mode } = useMode();
  // The statuses this team may set on many cards at once, and whether it sends cards to order.
  const bulkStatuses = BULK_STATUSES.filter((s) => !statusDenied(mode, s, { cots: true }));
  const canOrder = !statusDenied(mode, COTS_ORDERED, { cots: true });
  const [optimistic, addOptimistic] = useOptimistic(parts, (state, edits: Edit[]) =>
    state.map((p) => {
      const e = edits.find((x) => x.id === p.id);
      return e ? { ...p, ...planPartUpdate(p, e.changes, "ui").set } : p;
    }),
  );
  const [unpacking, setUnpacking] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Parts set In Stock on this visit stay in place, crossed out.
  const [marked, setStruck] = useState<Set<string>>(new Set());
  // One that came with more still needed goes back to the Order List: no longer crossed out.
  const struck = useMemo(() => new Set(optimistic.filter((p) => marked.has(p.id) && orderStatus(p) === COTS_IN_STOCK).map((p) => p.id)), [marked, optimistic]);
  const [arrivedStruck, setArrivedStruck] = useState<Set<string>>(new Set());
  // Parts whose X was pressed on this visit, gone before the server answers.
  const [cleared, setCleared] = useState<Set<string>>(new Set());
  const [now] = useState(() => Date.now());
  const params = useSearchParams();
  const rawGroup = params.get("group");
  const group: CategoryGroupId | null = rawGroup && isCategoryGroup(rawGroup) ? rawGroup : null;
  const category = group ? params.get("cat") : null;
  const groupOfCat = new Map(categories.map((c) => [c.id, c.group]));
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  // On a phone the boxes, Vendors, the status filters and the view picker fold under one Filter
  // button, so the first card isn't a screen down (Harel, 2026-12-25). A computer shows them all.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const folded = filtersOpen ? "" : "max-sm:hidden";
  // Cards, List (rows, made for phones) or Table, remembered by this browser.
  const [view, setView] = useStoredChoice("orbit-cots-view", ["cards", "list", "table"] as const, "cards");
  // On the Order List the vendor sections are on at first (Harel, 2026-11-24).
  const [byVendor, setByVendor] = useState(list === "order");
  // Vendors: a box per vendor on top; a box shows only that vendor's section (Harel, 2026-11-04).
  const [vendorPick, setVendorPick] = useState<string | null>(null);
  // Picking cards: "order" (Released's Send to order), "status" (set one status on all of them) or
  // "cart" (the Order List's Cart: parts from one vendor).
  const [selecting, setSelecting] = useState<"order" | "status" | "cart" | "merge" | null>(null);
  const [mergeName, setMergeName] = useState("");
  const ordering = selecting !== null;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set()); // groups shown per system
  const [addTo, setAddTo] = useState<string>(""); // "" = General, else a robot id
  const [cartTarget, setCartTarget] = useState(""); // "" = a new cart, else a cart id
  const [openCart, setOpenCart] = useState<string | null>(null); // one open cart, as with packs
  const [cartName, setCartName] = useState(""); // a new cart of parts with no product link
  // Inventory items taken off the order pages on this visit, gone before the server answers.
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  // The inventory items (the material picker's list): stock kinds and stock sizes come from them.
  const materials = useMaterials();
  const items = useMemo<GroupItem[]>(() => materials.flatMap((g) => g.items.map((i) => ({ id: i.id, name: i.name, category: g.id, raw: g.raw, specs: i.specs }))), [materials]);
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  // An order line's name with its stock size, on the order pages only (Harel, 2026-11-24).
  const nameOf = (p: CardPart) => withStockSize(orderTitle(p), stockSize(itemById.get(p.shelf?.itemId ?? p.inventoryItemId ?? "")));

  const places: Place[] = [{ robotId: null, name: "General" }, ...robots.map((r) => ({ robotId: r.id, name: r.name }))];

  function save(all: Edit[]) {
    // A part CAD removed only moves on to the shelf, or is cancelled.
    const edits = all.filter((e) => !e.changes.status || (ORDER_STATUSES as string[]).includes(e.changes.status) || !optimistic.find((p) => p.id === e.id)?.removedFromCadAt);
    if (edits.length < all.length) toast("A part removed from CAD can only be received or cancelled.", true);
    if (!edits.length) return;
    setError(null);
    if (list === "order") {
      setStruck((s) => {
        const next = new Set(s);
        for (const e of edits) {
          const part = optimistic.find((p) => p.id === e.id);
          // Only some came: the rest is still on the list, not crossed out.
          if (e.changes.status === COTS_IN_STOCK && part && e.changes.arrivedQty !== undefined && e.changes.arrivedQty < orderAmount(part)) continue;
          if (e.changes.status === COTS_IN_STOCK) {
            next.add(e.id);
            if (optimistic.some((p) => p.id === e.id && orderStatus(p) === COTS_ARRIVED)) setArrivedStruck((a) => new Set(a).add(e.id));
          }
          else if (e.changes.status) next.delete(e.id);
        }
        return next;
      });
    }
    startTransition(async () => {
      addOptimistic(edits);
      const r = await safeAction(() => updateCotsParts(edits));
      if (r.error) {
        setError(r.error);
        // Nothing saved: the cards it crossed out come back as they were.
        const ids = new Set(edits.map((e) => e.id));
        setStruck((s) => new Set([...s].filter((id) => !ids.has(id))));
        setArrivedStruck((s) => new Set([...s].filter((id) => !ids.has(id))));
      } else if (r.message) toast(r.message);
    });
  }
  // An order set In Stock asks how many came (2026-12-24); "In Stock?" and the card's own count
  // are about what's already on the shelf, so they don't.
  const [arriving, setArriving] = useState<{ row: Row; changes: PartChanges; total: number } | null>(null);
  const arrive = (row: Row, came: number, changes: PartChanges) => 
    // The item window may stay open past a first box: a lone part's amount is the one it showed.
    save(spreadArrived(row.members.map((m) => ({ id: m.id, amount: (row.members.length === 1 ? changes.arrivedOf : undefined) ?? orderAmount(m) })), came, changes));
  const saveRow = (row: Row) => (changes: PartChanges) => {
    if (changes.status === COTS_IN_STOCK && !changes.fromStock && !changes.fromShelfPrompt && row.members.some((m) => ORDERING.includes(orderStatus(m)))) {
      if (changes.arrivedQty !== undefined) return arrive(row, changes.arrivedQty, changes);
      const total = amountOf(row);
      if (total > 1) return setArriving({ row, changes, total });
    }
    save(row.members.length === 1 ? [{ id: row.members[0].id, changes }] : spreadCotsChanges(row.members, changes));
  };
  // A whole cart, or the picked cards, set In Stock asks too: a vendor's order often comes in two boxes.
  const [arrivingLines, setArrivingLines] = useState<{ title: string | null; rows: Row[]; ids: string[] } | null>(null);
  const saveMany = (ids: string[], changes: PartChanges, title: string | null = null) => {
    if (changes.status === COTS_IN_STOCK && !changes.fromStock && !changes.fromShelfPrompt && changes.arrivedQty === undefined) {
      const picked = new Set(ids);
      const rows = rowsOf(optimistic.filter((p) => picked.has(p.id) && ORDERING.includes(orderStatus(p)))).filter((r) => amountOf(r) > 0);
      if (rows.length > 1 || (rows[0] && amountOf(rows[0]) > 1)) return setArrivingLines({ title, rows, ids });
    }
    save(ids.map((id) => ({ id, changes })));
  };
  // A card linked to an inventory item opens the item's window with its order (Need to Order and
  // the order status); a card with no item still opens the part's window.
  const { openItem } = useInventoryPopup();
  const openRow = (row: Row) => {
    const p = row.part;
    const itemId = p.shelf?.itemId ?? p.inventoryItemId;
    if (!itemId) return undefined;
    return () =>
      openItem(itemId, undefined, {
        cotsOrder: {
          info: { quantity: amountOf(row), status: orderStatus(p), links: p.cotsLinks ?? [], unitPrice: p.unitPrice, sentBack: p.cotsSentBack ?? null, deliveryDate: p.cotsDeliveryDate ?? null, grouped: row.members.length > 1, elsewhere: elsewhereOf(row.members) },
          save: saveRow(row),
        },
      });
  };
  const clear = (ids: string[]) => {
    setCleared((s) => new Set([...s, ...ids]));
    startTransition(async () => {
      const r = await safeAction(() => clearInStock(ids));
      if (r.error) {
        setError(r.error);
        setCleared((s) => new Set([...s].filter((id) => !ids.includes(id))));
      }
    });
  };
  // "Remove from orders" on an inventory item's card: Inventory keeps the item as it is.
  const removeItem = (p: CardPart) => () => {
    setRemoved((s) => new Set(s).add(p.id));
    startTransition(async () => {
      const r = await safeAction(() => removeFromOrders(p.id));
      if (r.error) {
        setError(r.error);
        setRemoved((s) => new Set([...s].filter((id) => id !== p.id)));
      } else if (r.message) toast(r.message);
    });
  };
  // A part CAD removed while it was on order (Harel, 2026-12-31): received like any order, or cancelled.
  const removedOf = (row: Row): RemovedProps | undefined => {
    const p = row.part;
    if (!p.removedFromCadAt) return undefined;
    const waits = work && ORDERING.includes(orderStatus(p));
    return { shelf: p.classification === "cots", onReceive: waits ? () => saveRow(row)({ status: COTS_IN_STOCK }) : undefined, onCancel: waits ? () => void cancelOrder(row) : undefined };
  };
  const cancelOrder = async (row: Row) => {
    const ok = await askConfirm({ title: `Cancel the order of ${lineOf(row).title}?`, body: "It leaves the Order List and its units stop counting as on order. The vendor isn't told.", confirm: "Cancel the order", cancel: "Keep it" });
    if (!ok) return;
    const { id } = row.part;
    setRemoved((s) => new Set(s).add(id));
    startTransition(async () => {
      const r = await safeAction(() => cancelRemovedOrder(id));
      if (r.error) {
        setError(r.error);
        setRemoved((s) => new Set([...s].filter((x) => x !== id)));
      }
    });
  };
  const addItem = (itemId: string) => {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      const r = await safeAction(() => addCotsFromItem(itemId, addTo || null));
      if (r.error) setError(r.error);
      else setNotice(r.message ?? null);
    });
  };

  const inList = (p: CardPart) => {
    const s = orderStatus(p);
    return list === "released" ? s === COTS_RELEASED : ORDERING.includes(s) || (s === COTS_IN_STOCK && struck.has(p.id));
  };
  const shownInStock = (p: CotsViewPart) =>
    orderStatus(p) === COTS_IN_STOCK && !p.cotsClearedAt && !cleared.has(p.id) && (!p.cotsInStockAt || now - new Date(p.cotsInStockAt).getTime() < SHOWN_MS);
  const ofCategory = (p: CotsViewPart) => (!group || groupOf(groupOfCat.get(p.category)) === group) && (!category || p.category === category);
  const ofStatus = (p: CardPart) => list !== "order" || !statusFilter || orderStatus(p) === statusFilter || struck.has(p.id);
  const listed = optimistic.filter((p) => inList(p) && !removed.has(p.id));
  const cartOf = new Map<string, CotsCart>();
  for (const c of list === "order" ? carts : []) for (const id of c.partIds) cartOf.set(id, c);
  // Arrived parts (and ones set In Stock from there on this visit) sit in the Order List's Arrived section.
  const isArrived = (p: CardPart) => list === "order" && (orderStatus(p) === COTS_ARRIVED || (struck.has(p.id) && arrivedStruck.has(p.id)));
  const main = listed.filter((p) => ofCategory(p) && ofStatus(p) && !isArrived(p) && !cartOf.has(p.id));
  const arrived = listed.filter((p) => ofCategory(p) && isArrived(p) && !cartOf.has(p.id));
  // A cart shows while any of its parts is on the list (and passes the filters), with all of those.
  const shownCarts = (list === "order" ? carts : [])
    .map((cart) => ({ cart, members: listed.filter((p) => cartOf.get(p.id)?.id === cart.id) }))
    .filter((c) => c.members.some((p) => ofCategory(p) && ofStatus(p)));
  const inStock = optimistic.filter((p) => shownInStock(p) && !struck.has(p.id) && !removed.has(p.id) && ofCategory(p));
  const counts = new Map<string, { count: number }>();
  for (const p of listed)
    for (const key of [p.category, groupOf(groupOfCat.get(p.category))]) counts.set(key, { count: (counts.get(key)?.count ?? 0) + 1 });

  // ?part=<id>: clear a box filter that would hide it, then scroll to its card and let it glow.
  const target = params.get("part");
  useEffect(() => {
    if (!target) return;
    const part = parts.find((p) => p.id === target);
    if (part && !ofCategory(part)) pushQuery({ group: null, cat: null });
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const go = () => {
      const el = document.querySelector<HTMLElement>(`[data-part~="${CSS.escape(target)}"]`);
      // A long list is drawn a batch at a time (Gradual): the card may still be coming.
      if (!el) {
        if (tries++ < 40) timer = setTimeout(go, 150);
        return;
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.dataset.glow = "1";
      setTimeout(() => delete el.dataset.glow, 4000);
    };
    timer = setTimeout(go, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per target
  }, [target]);
  const statusCounts = new Map<string, number>();
  for (const p of listed) if (ofCategory(p)) statusCounts.set(orderStatus(p), (statusCounts.get(orderStatus(p)) ?? 0) + 1);

  // An inventory item sent to orders is its own line: it never joins a BOM part of the same name. Nor
  // does a part CAD removed: only its line is received to the shelf or cancelled.
  const linesOf = (ps: CotsViewPart[]) => {
    const at = new Map(ps.map((p, i) => [p.id, i]));
    const alone = (p: CotsViewPart) => !!p.restock || !!p.removedFromCadAt;
    return [...groupSameCots(ps.filter((p) => !alone(p))), ...ps.filter(alone).map((p) => [p])].sort((a, b) => at.get(a[0].id)! - at.get(b[0].id)!);
  };
  const rowsOf = (ps: CotsViewPart[]): Row[] =>
    linesOf(ps).map((members) => {
      if (members.length === 1) return { key: members[0].id, part: members[0], members };
      const [first] = members;
      const sum = (f: "quantity" | "stockCount") => members.reduce((n, m) => n + m[f], 0);
      return {
        key: `cots:${first.id}`,
        members,
        part: {
          ...first,
          id: `cots:${first.id}`,
          quantity: sum("quantity"),
          stockCount: sum("stockCount"),
          // The shelf of the first member with an item, covering every member on that item.
          shelf: shelfOf(members),
          shelfSuggestion: members.find((m) => m.shelfSuggestion)?.shelfSuggestion ?? null,
          memberIds: members.map((m) => m.id),
          // A merged line's name, given when it was merged (or since).
          orderName: members.find((m) => m.orderName)?.orderName ?? null,
          systemName: [...new Set(members.map((m) => m.systemName).filter(Boolean))].join(", "),
        },
      };
    });

  // The order line a row shows (Harel, 2026-11-20): its own name, else its inventory item's, else
  // the part's; on Released a pencil renames it for the order pages only. A merged line (parts
  // merged on Released) is tagged Merged with its parts' pictures together.
  // The amount to order (Harel, 2026-11-24): each part's (orderAmount), summed over a grouped line.
  // Typed on a grouped line, the first part takes it all and the others none, so the sum is it.
  const amountOf = (row: Row) => row.members.reduce((n, m) => n + orderAmount(m), 0);
  const amountProps = (row: Row): AmountProps => ({
    value: amountOf(row),
    // A removed part's amount is always set: there is no need of the robot's to go back to.
    typed: !row.part.removedFromCadAt && row.members.some((m) => m.orderQty != null),
    elsewhere: elsewhereOf(row.members),
    needs: list === "order" ? moreNeeded((row.members as CotsViewPart[]).filter((m) => ORDERING.includes(orderStatus(m)))) : 0,
    onChange: row.part.removedFromCadAt ? undefined : work ? (n) => save(row.members.map((m, i) => ({ id: m.id, changes: { orderQty: n === null ? null : i === 0 ? n : 0 } }))) : undefined,
  });
  const single = (p: CardPart): Row => ({ key: p.id, part: p, members: [p] });
  // An inventory item's ⋮: Change name, Add / Change link, Remove from orders (Harel, 2026-11-24).
  const itemMenu = (row: Row, overlay = false) =>
    row.part.restock && work ? (
      <ItemOrderMenu part={row.part} title={lineOf(row).title} bomName={bomTitle(row.part)} onRename={(name) => saveRow(row)({ orderName: name })} onRemove={removeItem(row.part)} overlay={overlay} />
    ) : null;
  // Copy list's line for one part.
  const cartLine = (p: CardPart): CartLine => ({ name: nameOf(p), amount: orderAmount(p) });
  // A line in the List view: the amount to order, and for an inventory item its shelf, not the
  // part's quantity, and Remove from orders.
  const listOrder = (row: Row) => {
    const p = row.part;
    const s = p.shelf;
    return {
      item: p.restock,
      detail: p.restock && s ? <span className="tabular-nums">{formatStock(s.inStock, s.sheet)} in stock{s.total > 0 ? ` · need ${formatStock(s.total, s.sheet)}` : ""}</span> : undefined,
      extra: (
        <>
          <OrderAmount {...amountProps(row)} size="sm" />
          {itemMenu(row)}
          {row.part.removedFromCadAt && <RemovedTag />}
          {removedOf(row) && <RemovedButtons removed={removedOf(row)!} compact />}
        </>
      ),
    };
  };
  const lineOf = (row: Row): OrderLine => {
    const merged = row.members.some((m) => m.orderMerge);
    return {
      title: nameOf(row.part),
      bomName: bomTitle(row.members[0]),
      renamed: !!row.part.orderName,
      onRename: list === "released" && work ? (name) => saveRow(row)({ orderName: name }) : undefined,
      merged: merged
        ? {
            count: row.members.length,
            thumbs: row.members.map(orderPicture),
            onUnmerge: work ? () => unmerge(row) : undefined,
          }
        : undefined,
    };
  };
  const unmerge = (row: Row) =>
    startTransition(async () => {
      setError(null);
      const r = await safeAction(() => unmergeOrderRows(row.members.filter((m) => m.orderMerge).map((m) => m.id)));
      if (r.error) setError(r.error);
    });

  const toggle = <T,>(set: Set<T>, v: T) => {
    const next = new Set(set);
    if (next.has(v)) next.delete(v);
    else next.add(v);
    return next;
  };

  // On Released, cards slide between the robot sections and the In order list section.
  const draggable = work && list === "released" && !ordering;
  const dragProps = (ids: string[], from: DragLoad["from"]) =>
    draggable
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.stopPropagation();
            e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ ids, from } satisfies DragLoad));
          },
        }
      : {};
  const dropTo = (to: DragLoad["from"]) => (load: DragLoad) => {
    if (load.from === to || !load.ids.length) return;
    save(load.ids.map((id) => ({ id, changes: to === "ordered" ? { status: COTS_ORDERED, cotsSentBack: null } : { status: COTS_RELEASED } })));
  };

  // Table view (Harel, 2026-11-24): not filtered to one group, the rows come in sections under
  // their category group's name.
  const tableGroups = (rows: Row[]): TableGroup[] => {
    if (group) return [{ key: "all", rows }];
    const bySection = new Map<string, Row[]>();
    for (const row of rows) {
      const g = groupOf(groupOfCat.get((row.part as CotsViewPart).category));
      bySection.set(g, [...(bySection.get(g) ?? []), row]);
    }
    if (bySection.size < 2) return [{ key: "all", rows }];
    const rank = (g: string) => {
      const i = CATEGORY_GROUPS.findIndex((x) => x.id === g);
      return i < 0 ? CATEGORY_GROUPS.length : i;
    };
    return [...bySection]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([g, list]) => ({ key: g, label: isCategoryGroup(g) ? groupLabel(g) : "Other", sub: String(list.length), rows: list, foldable: true }));
  };

  const renderRows = (
    rows: Row[],
    { small = false, from = "list", clearable: canClear = false }: { small?: boolean; from?: DragLoad["from"]; clearable?: boolean } = {},
  ) => {
    const clearable = canClear && work;
    return (
    view === "table" ? (
      <CotsTable groups={tableGroups(rows)} titleOf={(row) => lineOf(row).title} amountOf={amountProps} menuOf={itemMenu} removedOf={removedOf} saveRow={saveRow} struck={struck} orderList={list === "order" && !small} onClear={clearable ? clear : undefined} picking={ordering ? { selected, pick, dim } : undefined} />
    ) : view === "list" ? (
      <PartList>
        <Gradual>
        {rows.map((row) => {
          const ids = row.members.map((m) => m.id);
          return (
            <div key={row.key} data-box-key={row.key} className={`relative ${row.members.every((m) => struck.has(m.id)) ? "opacity-60" : ""} ${dim(row)}`} data-arrival={arrivedRow(row) ? "" : undefined} {...dragProps(ids, from)}>
              <PartListRow
                part={row.part}
                title={lineOf(row).title}
                save={saveRow(row)}
                selected={selected.has(row.key)}
                onToggleSelect={pick(row)}
                onOpen={openRow(row)}
                order={listOrder(row)}
              />
              {clearable && <ClearButton name={partTitle(row.part)} onClick={() => clear(ids)} />}
            </div>
          );
        })}
        </Gradual>
      </PartList>
    ) : (
      <div className="card-grid" style={{ "--card-min": small ? "200px" : list === "order" ? "300px" : "220px" } as React.CSSProperties}>
        <Gradual>
        {rows.map((row) => {
          const grouped = row.members.length > 1;
          const crossed = row.members.every((m) => struck.has(m.id));
          const variant = list === "order" && !small ? "order" : "default";
          const ids = row.members.map((m) => m.id);
          if (grouped && open.has(row.key) && !ordering)
            return (
              <GroupBox key={row.key} row={row} line={lineOf(row)} onClose={() => setOpen((s) => toggle(s, row.key))} {...dragProps(ids, from)}>
                {row.members.map((m) => (
                  <div key={m.id} {...dragProps([m.id], from)}>
                    <CotsCard part={m} save={saveRow(single(m))} onOpen={openRow(single(m))} showSystem highlightSystem variant={variant} shelfOnThumb struck={struck.has(m.id)} amount={amountProps(single(m))} />
                  </div>
                ))}
              </GroupBox>
            );
          return (
            <div key={row.key} data-box-key={row.key} className={`relative ${dim(row)}`} data-arrival={arrivedRow(row) ? "" : undefined} {...dragProps(ids, from)}>
              <CotsCard
                part={row.part}
                save={saveRow(row)}
                onOpen={openRow(row)}
                variant={variant} shelfOnThumb
                origin={list === "released" ? originOf(row.members[0]) : undefined}
                line={lineOf(row)}
                struck={crossed}
                group={grouped && !ordering ? { systems: new Set(row.members.map((m) => m.systemId)).size, onOpen: () => setOpen((s) => toggle(s, row.key)) } : undefined}
                selected={selected.has(row.key)}
                onToggleSelect={pick(row)}
                amount={amountProps(row)}
                menu={itemMenu(row, true)}
                removed={removedOf(row)}
              />
              {clearable && <ClearButton name={partTitle(row.part)} onClick={() => clear(ids)} />}
            </div>
          );
        })}
        </Gradual>
      </div>
    ));
  };

  // A list split by General and robot, each with a small heading (for the small sections and
  // the vendor sections).
  const byPlace = (ps: CotsViewPart[], opts: Parameters<typeof renderRows>[1] = {}) =>
    places.map((place) => {
      const rows = rowsOf(ps.filter((p) => p.robotId === place.robotId));
      return rows.length ? (
        <BomProvider key={place.robotId ?? "general"} value={{ inventory: [], isAdmin: false, robotId: place.robotId ?? undefined }}>
          <div className="space-y-2">
            <div translate="no" className="text-xs font-semibold text-subtle">{place.name}</div>
            {renderRows(rows, opts)}
          </div>
        </BomProvider>
      ) : null;
    });

  const placeRows = places.map((place) => ({ place, rows: rowsOf(main.filter((p) => p.robotId === place.robotId)) }));
  const rowsByPlace = (ps: CotsViewPart[]) => places.flatMap((place) => rowsOf(ps.filter((p) => p.robotId === place.robotId)));
  const vendors = [...new Set(main.map(vendorOf))].sort((a, b) => (a === NO_VENDOR ? 1 : b === NO_VENDOR ? -1 : a.localeCompare(b)));
  const shownVendors = vendors.filter((v) => !vendorPick || !vendors.includes(vendorPick) || v === vendorPick);
  // Released: the parts already on the order list, in a small section below.
  const queued = list === "released" ? optimistic.filter((p) => orderStatus(p) === COTS_ORDERED && ofCategory(p)) : [];
  // The list's lines as they're drawn now (one vendor's while its box is on), and with them every
  // other line on the page: Status changes any of them, the other bars only the list's own.
  const allRows = byVendor ? shownVendors.flatMap((v) => rowsByPlace(main.filter((p) => vendorOf(p) === v))) : placeRows.flatMap((r) => r.rows);
  const arrivedRows = rowsByPlace(arrived);
  const pickRows = selecting === "status" ? [...allRows, ...arrivedRows, ...rowsByPlace(queued), ...rowsByPlace(inStock)] : allRows;
  // What's picked and still shown: a card another filter or vendor hides is left alone.
  const picked = pickRows.filter((r) => selected.has(r.key));
  // Cart: the first card picked sets the vendor; only cards with a link from it can join.
  const cartPick = selecting === "cart" ? (allRows.find((r) => selected.has(r.key)) ?? null) : null;
  const cartVendor = cartPick && vendorOf(cartPick.part);
  // Only the list's own cards: a cart's are picked from (and moved by) the list.
  const listKeys = new Set(allRows.map((r) => r.key));
  // Parts with no product link make a cart of their own too, under a name (Harel, 2026-11-24).
  const pickable = (row: Row) =>
    selecting === "status" || (selecting !== "cart" && listKeys.has(row.key)) || (selecting === "cart" && listKeys.has(row.key) && !row.members.some((m) => cartOf.has(m.id)) && (!cartVendor || vendorOf(row.part) === cartVendor));
  const vendorRows = cartVendor ? allRows.filter(pickable) : [];
  const pick = (row: Row) => (ordering && pickable(row) ? () => setSelected((s) => toggle(s, row.key)) : undefined);
  const dim = (row: Row) => (ordering && !pickable(row) ? "opacity-40" : "");
  // While picking, a long press (or a mouse drag) draws a box; the cards it crosses join by the
  // tap's rules (a cart takes one vendor's, set by the first) (Harel, 2026-11-17).
  const boxRef = useBoxSelect({
    enabled: ordering,
    selector: "[data-box-key]",
    keyOf: (el) => el.dataset.boxKey ?? null,
    onBox: (keys) => {
      const next = new Set(selected);
      let vendor = cartVendor;
      for (const key of keys) {
        const row = pickRows.find((r) => r.key === key);
        if (!row || next.has(key)) continue;
        if (selecting === "cart" && (!listKeys.has(key) || row.members.some((m) => cartOf.has(m.id)) || (vendor && vendorOf(row.part) !== vendor))) continue;
        vendor ??= vendorOf(row.part);
        next.add(key);
      }
      setSelected(next);
    },
  });
  const sendToOrder = () => {
    const ids = picked.flatMap((r) => r.members.map((m) => m.id));
    save(ids.map((id) => ({ id, changes: { status: COTS_ORDERED, cotsSentBack: null } })));
    setSelecting(null);
    setSelected(new Set());
  };
  const setStatusOfSelected = (status: string) => {
    const ids = picked.flatMap((r) => r.members.map((m) => m.id));
    saveMany(ids, status === COTS_ORDERED ? { status, cotsSentBack: null } : { status });
    setSelecting(null);
    setSelected(new Set());
  };
  const toggleSelecting = (m: "order" | "status" | "cart" | "merge") => {
    setSelecting((cur) => (cur === m ? null : m));
    setMergeName("");
    setSelected(new Set());
    setCartTarget("");
    setCartName("");
  };
  // Released's Merge: the picked lines' parts become one order line, if they share one inventory
  // item (or have none) (Harel, 2026-11-20).
  const mergeRows = picked;
  const mergeParts = mergeRows.flatMap((r) => r.members);
  const mergeBlocked = mergeParts.length > 0 && !sameItemForMerge(mergeParts);
  const submitMerge = () => {
    const name = mergeName.trim() || (mergeRows[0] ? orderTitle(mergeRows[0].part) : "");
    setError(null);
    startTransition(async () => {
      const r = await safeAction(() => mergeOrderRows(mergeParts.map((m) => m.id), name));
      if (r.error) setError(r.error);
      else toggleSelecting("merge");
    });
  };
  // A cart with no vendor ("") holds parts with no product link.
  const noLink = cartVendor === NO_VENDOR;
  const vendorCarts = cartVendor ? shownCarts.filter((c) => c.cart.vendor === (noLink ? "" : cartVendor)) : [];
  const targetCart = vendorCarts.find((c) => c.cart.id === cartTarget)?.cart ?? null;
  const submitCart = () => {
    const ids = picked.flatMap((r) => r.members.map((m) => m.id));
    setError(null);
    startTransition(async () => {
      const r = await safeAction(() => saveCotsCart(targetCart?.id ?? null, ids, noLink && !targetCart ? cartName : undefined));
      if (r.error) setError(r.error);
      else toggleSelecting("cart");
    });
  };
  const cartLayout = view === "list" ? "list" : "cards";
  // A part inside an open cart: the Order List's own card, or its row in the List view.
  const cartMember = (p: CardPart) => {
    const row = single(p);
    return cartLayout === "list" ? (
      <PartListRow part={p} save={saveRow(row)} onOpen={openRow(row)} title={nameOf(p)} order={listOrder(row)} />
    ) : (
      <CotsCard part={p} save={saveRow(row)} onOpen={openRow(row)} variant="order" shelfOnThumb struck={struck.has(p.id)} line={{ title: nameOf(p), bomName: bomTitle(p), renamed: !!p.orderName }} amount={amountProps(row)} menu={itemMenu(row, true)} removed={removedOf(row)} />
    );
  };
  const removeFromCart = (cartId: string) => (ids: string[]) =>
    startTransition(async () => {
      const r = await safeAction(() => removeFromCotsCart(cartId, ids));
      if (r.error) setError(r.error);
    });
  useEscape(ordering, () => {
    setSelecting(null);
    setSelected(new Set());
  });

  const filtersOn = [vendorPick, statusFilter, group].filter(Boolean).length;
  return (
    <div className={`flex flex-col gap-5 ${ordering ? "hold-area pb-20" : ""}`} ref={boxRef}>
      <div className={folded}>
        <CategoryBoxes
          compact
          categories={categories}
          counts={counts}
          group={group}
          category={category}
          onGroup={(g) => pushQuery({ group: g, cat: null })}
          onCategory={(c) => pushQuery({ cat: c })}
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5 max-sm:-order-1 sm:gap-2.5">
        <button
          type="button"
          onClick={() => setFiltersOpen((o) => !o)}
          aria-expanded={filtersOpen}
          className={`press flex min-h-9 items-center gap-1.5 rounded-lg border px-3 py-1 text-xs font-semibold active:scale-[0.98] sm:hidden ${
            filtersOpen || filtersOn ? "border-accent bg-accent/10 text-accent" : "border-line-strong bg-raised text-muted"
          }`}
        >
          Filter
          {filtersOn > 0 && <span className="rounded-full bg-accent px-1.5 text-white tabular-nums">{filtersOn}</span>}
        </button>
        <button
          type="button"
          onClick={() => {
            setByVendor((v) => !v);
            setVendorPick(null);
          }}
          aria-pressed={byVendor}
          className={`${folded} press rounded-lg border px-2.5 py-1 text-xs font-semibold sm:px-3.5 sm:py-1.5 transition-colors active:scale-[0.98] ${
            byVendor ? "border-accent bg-accent text-white" : "border-line-strong bg-raised text-muted hover:text-fg"
          }`}
        >
          Vendors
        </button>
        {work && <button
          type="button"
          onClick={() => toggleSelecting("status")}
          aria-pressed={selecting === "status"}
          className={`press rounded-lg border px-2.5 py-1 text-xs font-semibold sm:px-3.5 sm:py-1.5 transition-colors active:scale-[0.98] ${
            selecting === "status" ? "border-accent bg-accent text-white" : "border-line-strong bg-raised text-muted hover:text-fg"
          }`}
        >
          Status
        </button>}
        {list === "order" &&
          ORDER_FILTERS.map((s) => {
            const color = getCotsStatus(s)?.color ?? "#94a3b8";
            const on = statusFilter === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter((cur) => (cur === s ? null : s))}
                aria-pressed={on}
                style={{ borderColor: color, background: on ? `${color}40` : undefined }}
                className={`${folded} press flex items-center gap-1.5 rounded-lg border-2 px-2.5 py-1 text-xs font-bold text-fg transition-colors active:scale-[0.98] sm:gap-2 sm:px-3.5 sm:py-1.5 sm:text-sm`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                {s === COTS_ORDERED ? (
                  <>
                    <span className="sm:hidden">Order List</span>
                    <span className="hidden sm:inline">In Order List</span>
                  </>
                ) : (
                  s
                )}
                <span className="font-mono text-xs tabular-nums">{statusCounts.get(s) ?? 0}</span>
              </button>
            );
          })}
        {/* Cards / List / Table, on the status filters' line (Harel, 2026-11-13). */}
        <span className={`contents ${folded}`}>
          <ViewPicker
            value={view}
            onChange={setView}
            options={[
              { value: "cards", label: "Cards" },
              { value: "list", label: "List" },
              { value: "table", label: "Table" },
            ]}
          />
        </span>
        {group && (
          <button type="button" onClick={() => pushQuery({ group: null, cat: null })} className="press rounded-full border border-line-strong px-3 py-1 text-xs font-medium text-fg-2 hover:text-fg">
            {categories.find((c) => c.id === category)?.label ?? groupLabel(group)} ✕
          </button>
        )}
        {/* Whoever has the boxes is usually here (Harel, 2026-12-31): the same window as Inventory's Scan. */}
        {list === "order" && work && !ordering && (
          <button
            type="button"
            onClick={() => setUnpacking(true)}
            title="Scan what came, one item after another: each goes from In Route onto the shelf"
            className="press ml-auto flex min-h-10 items-center gap-1.5 rounded-xl border border-accent/60 bg-raised px-4 py-2 text-base font-bold text-accent transition-colors hover:bg-accent/10 active:scale-[0.98]"
          >
            <Icon name="box" className="h-5 w-5" />
            Unpack
          </button>
        )}
        {list === "order" && work && (
          <button
            type="button"
            onClick={() => toggleSelecting("cart")}
            aria-pressed={selecting === "cart"}
            title="Pick parts from one vendor to buy together"
            className={`press ${ordering ? "ml-auto" : ""} flex min-h-10 items-center gap-1.5 rounded-xl px-5 py-2 text-base font-bold shadow-lg transition-colors active:scale-[0.98] ${
              selecting === "cart" ? "border border-line-strong bg-surface text-fg" : "bg-amber-400 text-slate-950 shadow-amber-400/40 hover:bg-amber-300"
            }`}
          >
            {selecting === "cart" ? (
              "Cancel"
            ) : (
              <>
                <Icon name="cart" className="h-5 w-5" />
                Cart
              </>
            )}
          </button>
        )}
        {list === "released" && (
          // Phone: the add row (place + search) takes the full width and Send to order sits on its own
          // row under it, so they never overlap; from sm up they share one wrapping row, tops aligned
          // and all 48px tall, so "+ Add without searching" under the box doesn't push the others down.
          <div className="ml-auto flex w-full min-w-0 flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-end lg:w-auto lg:flex-nowrap">
            {edit && shelf && !ordering && (
              <div className="flex w-full min-w-0 items-start gap-2 sm:w-auto sm:flex-1 lg:flex-none">
                <select value={addTo} onChange={(e) => setAddTo(e.target.value)} className="input min-h-12 w-auto max-w-[40%] shrink-0 py-2 text-sm sm:max-w-none" aria-label="Add the card to">
                  {places.map((p) => (
                    <option key={p.robotId ?? ""} value={p.robotId ?? ""}>
                      Add to: <span translate="no">{p.name}</span>
                    </option>
                  ))}
                </select>
                <AddBoxSlot shelf={shelf} onPick={addItem} />
              </div>
            )}
            <div className="flex gap-2 sm:contents">
            {work && (
              // Merge, beside the search box: several lines become one order (Harel, 2026-11-20).
              <button
                type="button"
                onClick={() => toggleSelecting("merge")}
                aria-pressed={selecting === "merge"}
                title="Pick parts to order as one, under one name"
                className={`press min-h-12 shrink-0 rounded-xl border px-5 py-2.5 text-base font-bold transition-colors active:scale-[0.98] ${
                  selecting === "merge" ? "border-line-strong bg-surface text-fg" : "border-accent/60 bg-raised text-accent hover:bg-accent/10"
                }`}
              >
                {selecting === "merge" ? "Cancel" : "⧉ Merge"}
              </button>
            )}
            {work && canOrder && <button
              onClick={() => toggleSelecting("order")}
              aria-pressed={selecting === "order"}
              className={`press min-h-12 rounded-xl px-7 py-2.5 text-lg font-bold max-sm:flex-1 max-sm:px-3 max-sm:text-base sm:shrink-0 shadow-lg transition-colors active:scale-[0.98] ${
                selecting === "order" ? "border border-line-strong bg-surface text-fg" : "bg-amber-400 text-slate-950 shadow-amber-400/40 hover:bg-amber-300"
              }`}
            >
              {selecting === "order" ? "Cancel" : "🛒 Send to order"}
            </button>}
            </div>
          </div>
        )}
      </div>

      {error && <Notice tone="error">Couldn&apos;t save: {error}</Notice>}
      {notice && !error && (
        <Notice tone="success" className="flex items-center gap-2">
          <span className="flex-1">{notice}</span>
          <button type="button" className="press" aria-label="Dismiss" onClick={() => setNotice(null)}>
            <Icon name="close" className="h-4 w-4" />
          </button>
        </Notice>
      )}

      {byVendor && vendors.length > 0 && (
        <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible" role="group" aria-label="Vendors">
          {vendors.map((v) => {
            const on = vendorPick === v;
            return (
              <button
                key={v}
                type="button"
                aria-pressed={on}
                onClick={() => setVendorPick(on ? null : v)}
                className={`card-interactive group flex h-12 shrink-0 items-center gap-2.5 overflow-hidden pr-3 text-left active:scale-[0.98] ${on ? "border-accent ring-2 ring-accent" : ""}`}
              >
                <span className="flex h-full w-12 shrink-0 items-center justify-center bg-gradient-to-br from-sky-500/25 via-raised to-amber-400/20 text-sky-400">
                  <Icon name="cart" className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-xs leading-tight font-bold whitespace-nowrap text-fg">{v}</span>
                  <span className="font-mono text-[0.6875rem] text-subtle tabular-nums">{rowsOf(main.filter((p) => vendorOf(p) === v)).length}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* The whole Order List's cost (Harel, 2026-12-31), what is still to buy or on its way. */}
      {list === "order" && (
        <div className="flex justify-end empty:hidden">
          <PriceTotal label="Order List total" className="text-lg" lines={listed.filter((p) => !isArrived(p) && orderStatus(p) !== COTS_IN_STOCK).map((p) => ({ unitPrice: p.unitPrice, amount: orderAmount(p) }))} />
        </div>
      )}

      {shownCarts.length > 0 && (
        <Section title="Carts" count={shownCarts.length}>
          <BomProvider value={{ inventory: [], isAdmin: false }}>
            {view === "table" ? (
              // Table view: the carts as one table, each cart a header row whose ▾ folds its parts
              // (Harel, 2026-11-24).
              <CotsTable
                groups={shownCarts.map(({ cart, members }) => ({
                  key: cart.id,
                  label: cartTitle(cart),
                  sub: (
                    <>
                      {`${members.length} part${members.length === 1 ? "" : "s"}`} <PriceTotal className="ml-1 text-xs" lines={members.map((p) => ({ unitPrice: p.unitPrice, amount: orderAmount(p) }))} />
                    </>
                  ),
                  foldable: true,
                  right: (
                    <>
                      <CartStatus cart={cart} members={members} save={(ids, changes) => saveMany(ids, changes, cartTitle(cart))} compact />
                      <CartButton cart={cart} members={members} lineOf={cartLine} />
                    </>
                  ),
                  rows: members.map(single),
                }))}
                titleOf={(row) => nameOf(row.part)}
                amountOf={amountProps}
                menuOf={itemMenu}
                removedOf={removedOf}
                saveRow={saveRow}
                struck={struck}
                orderList
              />
            ) : (
              <OpenBatchContext.Provider value={{ id: openCart, set: setOpenCart }}>
                {/* Like Factory Fab's packs: cards, or rows in the List view. */}
                <div className={cartLayout === "list" ? "list-stack fab-grid" : "card-grid fab-grid"} style={{ "--card-min": "220px" } as React.CSSProperties}>
                  {shownCarts.map(({ cart, members }) => (
                    <CartCard
                      key={cart.id}
                      cart={cart}
                      members={members}
                      layout={cartLayout}
                      save={(ids, changes) => saveMany(ids, changes, cartTitle(cart))}
                      card={cartMember}
                      onRemove={removeFromCart(cart.id)}
                      lineOf={cartLine}
                    />
                  ))}
                </div>
              </OpenBatchContext.Provider>
            )}
          </BomProvider>
        </Section>
      )}

      {byVendor ? (
        vendors.length === 0 && arrived.length === 0 ? (
          <Empty list={list} />
        ) : (
          shownVendors.map((v) => {
            const ps = main.filter((p) => vendorOf(p) === v);
            const rows = rowsOf(ps);
            return (
              <Section key={v} title={v} count={rows.length}>
                {v === NO_VENDOR && view === "table" ? (
                  // Table view: each kind a header row that folds, like a cart's (Harel, 2026-11-24).
                  <CotsTable
                    groups={kindsOf(rows, items).map((k) => ({ ...k, sub: `${k.rows.length} to order`, foldable: true }))}
                    titleOf={(row) => lineOf(row).title}
                    amountOf={amountProps}
                    menuOf={itemMenu}
                    removedOf={removedOf}
                    saveRow={saveRow}
                    struck={struck}
                    orderList={list === "order"}
                  />
                ) : v === NO_VENDOR ? (
                  // By stock kind, big and simple (Harel, 2026-11-24).
                  <StockKinds rows={rows} items={items}>
                    {(kind) => {
                      const ids = new Set(kind.flatMap((r) => r.members.map((m) => m.id)));
                      return byPlace(ps.filter((p) => ids.has(p.id)));
                    }}
                  </StockKinds>
                ) : (
                  byPlace(ps)
                )}
              </Section>
            );
          })
        )
      ) : (
        <>
          {placeRows.map(({ place, rows }) =>
            place.robotId === null || rows.length ? (
              <BomProvider key={place.robotId ?? "general"} value={{ inventory: [], isAdmin: false, robotId: place.robotId ?? undefined }}>
                <Section title={place.robotId ? `In ${place.name}` : "General"} count={rows.length || undefined} onDropParts={draggable ? dropTo("list") : undefined}>
                  {rows.length ? renderRows(rows) : <p className="text-sm text-subtle">Parts that don&apos;t belong to a robot will show here.</p>}
                </Section>
              </BomProvider>
            ) : null,
          )}
          {allRows.length === 0 && arrived.length === 0 && <Empty list={list} />}
        </>
      )}

      {list === "released" && (
        <Section title="In order list" count={queued.length} small defaultOpen={false} onDropParts={draggable ? dropTo("ordered") : undefined}>
          {queued.length === 0 ? (
            <p className="rounded-lg border border-dashed border-line py-6 text-center text-sm text-subtle">Drag parts here, or set a card&apos;s status to In Order List (phones can&apos;t drag).</p>
          ) : (
            byPlace(queued, { small: true, from: "ordered" })
          )}
        </Section>
      )}

      {arrived.length > 0 && (
        <div className="rounded-xl border border-teal-400/55 bg-teal-500/[0.03] p-3 shadow-[0_0_20px_-4px_rgba(20,184,166,0.32)] ring-1 ring-teal-400/30">
          <Section title="Arrived" count={rowsOf(arrived).length}>
            {byPlace(arrived)}
          </Section>
        </div>
      )}

      {inStock.length > 0 && (
        <Section title="In stock" count={inStock.length} small defaultOpen={false}>
          {byPlace(inStock, { small: true, clearable: true })}
        </Section>
      )}

      {unpacking && (
        <Suspense fallback={null}>
          <UnpackWindow onClose={() => setUnpacking(false)} />
        </Suspense>
      )}

      {arriving && (
        <ArrivedWindow title={lineOf(arriving.row).title} total={arriving.total} onSave={(came) => arrive(arriving.row, came, arriving.changes)} onClose={() => setArriving(null)} />
      )}

      {arrivingLines && (
        <ArrivedLinesWindow
          title={arrivingLines.title}
          lines={arrivingLines.rows.map((r) => ({ key: r.key, title: lineOf(r).title, total: amountOf(r) }))}
          onAll={() => save(arrivingLines.ids.map((id) => ({ id, changes: { status: COTS_IN_STOCK } })))}
          onSave={(came) => save(arrivingLines.rows.flatMap((r) => spreadArrived(r.members.map((m) => ({ id: m.id, amount: orderAmount(m) })), came.get(r.key) ?? 0)))}
          onClose={() => setArrivingLines(null)}
        />
      )}

      {selecting === "status" && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono font-semibold tabular-nums">{picked.length} selected</span>
            <span className="text-subtle">Set to:</span>
            {bulkStatuses.map((s) => {
              const color = getCotsStatus(s)?.color ?? "#94a3b8";
              return (
                <button
                  key={s}
                  type="button"
                  disabled={pending || picked.length === 0}
                  onClick={() => setStatusOfSelected(s)}
                  style={{ borderColor: color }}
                  className="press flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-bold text-fg transition-colors hover:bg-raised active:scale-[0.98] disabled:opacity-50"
                >
                  <span className="h-2 w-2 rounded-full" style={{ background: color }} />
                  {s}
                </button>
              );
            })}
            <span className="ml-auto" />
            <button className="btn" onClick={() => setSelected(new Set([...allRows, ...arrivedRows].map((r) => r.key)))}>
              Select all
            </button>
            <button className="btn" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              Clear
            </button>
            <button className="btn" onClick={() => toggleSelecting("status")}>
              Done
            </button>
          </div>
        </div>
      )}

      {selecting === "cart" && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold tabular-nums">{picked.length} selected</span>
            <span className="text-subtle">
              {noLink ? "No product link: tap more parts without one." : cartVendor ? `From ${cartVendor}: tap more of its parts.` : "Tap the parts to buy together, all from one vendor (or all with no link)."}
            </span>
            <span className="ml-auto" />
            {vendorCarts.length > 0 && (
              <select className="input w-auto py-1" value={targetCart?.id ?? ""} onChange={(e) => setCartTarget(e.target.value)} aria-label="Cart to add to">
                <option value="">New cart</option>
                {vendorCarts.map(({ cart, members }) => (
                  <option key={cart.id} value={cart.id}>
                    {`${cart.name ?? shortDay(cart.createdAt)} · ${members.length} part${members.length === 1 ? "" : "s"}`}
                  </option>
                ))}
              </select>
            )}
            {noLink && !targetCart && (
              // A cart of parts with no link is named by whoever makes it (Harel, 2026-11-24).
              <input
                value={cartName}
                onChange={(e) => setCartName(e.target.value)}
                placeholder="Name the cart, e.g. Plates – mentor's supplier"
                aria-label="Name of the cart"
                maxLength={120}
                className="input w-full min-w-0 py-1 sm:w-72"
              />
            )}
            {cartVendor && vendorRows.some((r) => !selected.has(r.key)) && (
              <button type="button" className="btn active:scale-[0.98]" onClick={() => setSelected(new Set(vendorRows.map((r) => r.key)))}>
                {noLink ? "All without a link" : `All of ${cartVendor}`}
              </button>
            )}
            <button className="btn-primary active:scale-[0.98]" disabled={pending || picked.length === 0 || (noLink && !targetCart && !cartName.trim())} onClick={submitCart}>
              {targetCart ? "✓ Add to cart" : "✓ Create cart"}
            </button>
            <button className="btn active:scale-[0.98]" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              Clear
            </button>
          </div>
        </div>
      )}

      {selecting === "merge" && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold tabular-nums">{picked.length} selected</span>
            {mergeBlocked ? (
              <span className="text-bad">{MERGE_ITEMS_DIFFER}</span>
            ) : (
              <span className="text-subtle">Tap the parts to order as one.</span>
            )}
            <span className="ml-auto" />
            <input
              value={mergeName}
              onChange={(e) => setMergeName(e.target.value)}
              placeholder={mergeRows[0] ? orderTitle(mergeRows[0].part) : "Name of the order"}
              aria-label="Name of the merged order"
              maxLength={200}
              className="input w-full min-w-0 py-1 sm:w-64"
            />
            <button className="btn-primary active:scale-[0.98]" disabled={pending || mergeParts.length < 2 || mergeBlocked} onClick={submitMerge}>
              ⧉ Merge
            </button>
            <button className="btn active:scale-[0.98]" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              Clear
            </button>
          </div>
        </div>
      )}

      {selecting === "order" && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold tabular-nums">{picked.length} selected</span>
            <span className="text-subtle">Tap the parts to order.</span>
            <span className="ml-auto" />
            <button className="btn-primary" disabled={pending || picked.length === 0} onClick={sendToOrder}>
              ✓ Send to order list
            </button>
            <button className="btn" onClick={() => setSelected(new Set(allRows.map((r) => r.key)))}>
              Select all
            </button>
            <button className="btn" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>
              Clear
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Released's search box: the Inventory page's own, handing the picked or new item to the page.
function AddBoxSlot({ shelf, onPick }: { shelf: CotsShelf; onPick: (itemId: string) => void }) {
  const [q, setQ] = useState("");
  return (
    <div className="flex w-full min-w-0 flex-1 lg:w-[28rem] lg:flex-none">
      <AddBox q={q} setQ={setQ} {...shelf} defaultCategory={null} placeholder="Add a COTS part: type a name or paste a link" onPick={onPick} newStock="0" />
    </div>
  );
}

function Empty({ list }: { list: "released" | "order" }) {
  return (
    <p className="rounded-lg border border-dashed border-line py-8 text-center text-sm text-subtle">
      {list === "released" ? "No released COTS parts." : "Nothing on the order list."}
    </p>
  );
}

// The X on a card in an In stock section.
function ClearButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title="Clear from In stock"
      aria-label={`Clear ${name} from In stock`}
      className="press absolute -top-2 -right-2 z-30 flex h-7 w-7 items-center justify-center rounded-full border border-line-strong bg-surface text-subtle shadow-md hover:text-fg active:scale-[0.98]"
    >
      <Icon name="close" className="h-3.5 w-3.5" />
    </button>
  );
}

function Section({
  title,
  count,
  small = false,
  defaultOpen = true,
  onDropParts,
  children,
}: {
  title: string;
  count?: number;
  small?: boolean;
  defaultOpen?: boolean;
  onDropParts?: (load: DragLoad) => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [over, setOver] = useState(false);
  const dropProps = onDropParts && {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      setOver(false);
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      if (raw) {
        e.preventDefault();
        onDropParts(JSON.parse(raw) as DragLoad);
      }
    },
  };
  return (
    <section {...dropProps} className={`-m-2 space-y-3 rounded-xl p-2 transition-colors ${over ? "bg-accent/5 ring-2 ring-accent/40" : ""}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex w-full items-center gap-3 py-1 text-left">
        <Chevron open={open} small={small} />
        <h2 className={small ? "text-base font-semibold text-fg-2" : "display text-2xl font-bold"}>{title}</h2>
        {count !== undefined && <span className="rounded-full bg-raised px-2.5 py-0.5 font-mono text-sm font-bold text-fg-2 tabular-nums">{count}</span>}
        <div className={`flex-1 ${small ? "h-px bg-line" : "h-0.5 bg-line-strong"}`} />
      </button>
      {open && children}
    </section>
  );
}

// The same part from several systems, opened: a big card across the row with the part's name and
// total on top (click it to close) and each system's part inside, its system highlighted.
function GroupBox({ row, line, onClose, children, ...drag }: { row: Row; line: OrderLine; onClose: () => void; children: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const p = row.part;
  const merged = line.merged;
  return (
    <div {...drag} style={{ gridColumn: "1 / -1", ...statusTint(orderStatus(p)) }} className="card-interactive flex flex-col ring-2 ring-amber-400/70 ring-offset-2 ring-offset-ink">
      <button type="button" onClick={onClose} aria-expanded className="press flex items-center gap-3 p-3 text-left">
        <span className="thumb-well thumb-cots flex h-14 w-20 shrink-0 items-center justify-center rounded-md">
          <Thumb part={{ thumbUrl: orderPicture(p) }} dim={dimPicture(p)} size={52} />
        </span>
        <span className="min-w-0 flex-1">
          <span translate="no" dir="auto" className="block truncate text-base font-semibold text-fg">{line.title}</span>
          <span className="font-mono text-xs text-subtle tabular-nums">
            ×{p.quantity} {merged ? `· ${merged.count} parts merged` : `in ${new Set(row.members.map((m) => m.systemId)).size} systems`}
          </span>
        </span>
        <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[0.6875rem] font-bold text-amber-950">Close ⧉</span>
      </button>
      {merged?.onUnmerge && (
        <div className="flex justify-end border-t border-line px-3 py-2">
          <button type="button" className="btn active:scale-[0.98]" onClick={merged.onUnmerge}>
            Unmerge
          </button>
        </div>
      )}
      <div className="card-grid cursor-default border-t border-line p-3" style={{ "--card-min": "240px" } as React.CSSProperties}>
        {children}
      </div>
    </div>
  );
}

// The table ("chart") view of the same cards, lined like Google Sheets (globals.css .cots-table).
// `groups`: sections of rows, each under a header row with its name when it has one; a cart's
// header row (`foldable`) has a ▸ / ▾ that folds its rows, and its status and button on the right.
type TableGroup = { key: string; label?: string; sub?: React.ReactNode; right?: React.ReactNode; foldable?: boolean; rows: Row[] };

function CotsTable({
  groups,
  titleOf,
  amountOf,
  menuOf,
  removedOf,
  saveRow,
  struck,
  orderList,
  onClear,
  picking,
}: {
  groups: TableGroup[];
  menuOf?: (row: Row) => React.ReactNode; // an inventory item's ⋮
  removedOf?: (row: Row) => RemovedProps | undefined; // a part CAD removed while it was on order
  titleOf: (row: Row) => string; // the order line's name, with its stock size
  amountOf: (row: Row) => AmountProps;
  saveRow: (row: Row) => (changes: PartChanges) => void;
  struck: Set<string>;
  orderList: boolean;
  onClear?: (ids: string[]) => void;
  // Send to order, Cart, Merge and Status pick rows here too: a checkbox per row, and the box
  // drag finds the rows by data-box-key (ORD-15).
  picking?: { selected: Set<string>; pick: (row: Row) => (() => void) | undefined; dim: (row: Row) => string };
}) {
  const currency = useCurrency();
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const columns = (onClear ? 11 : 10) + (picking ? 1 : 0);
  const row = (row: Row) => {
    const p = row.part;
    const link = p.cotsLinks?.[0];
    const amount = amountOf(row);
    const total = orderTotal(p, amount.value);
    const crossed = row.members.every((m) => struck.has(m.id));
    const s = p.shelf;
    // An inventory item sent to orders: its shelf, not a part's quantity (Harel, 2026-11-24).
    const item = p.restock;
    const toggle = picking?.pick(row);
    const picked = !!picking?.selected.has(row.key);
    const removed = removedOf?.(row);
    return (
      <tr key={row.key} data-box-key={picking ? row.key : undefined} data-selected={picked || undefined} className={`${crossed ? "opacity-60" : ""} ${picking?.dim(row) ?? ""} ${picked ? "outline-2 -outline-offset-2 outline-accent" : ""}`} style={statusTint(orderStatus(p))}>
        {picking && (
          <td>
            {toggle && <Checkbox checked={picked} onChange={toggle} label={`Pick ${titleOf(row)}`} />}
          </td>
        )}
        <td>
          <ThumbLocate part={p} />
        </td>
        <td className={`sheet-name font-semibold ${crossed ? "line-through" : ""} ${row.members.length > 1 ? "text-warn" : ""}`}>
          <span className="flex items-center justify-between gap-1">
            {link ? (
              <a href={link.url} target="_blank" rel="noreferrer" className="min-w-0 truncate text-info underline-offset-2 hover:underline">
                {titleOf(row)}
              </a>
            ) : (
              <span className="min-w-0 truncate">{titleOf(row)}</span>
            )}
            {removed && <RemovedTag />}
            {menuOf?.(row)}
          </span>
        </td>
        <td className="text-muted">{item ? "Inventory" : p.systemName}</td>
        <td className="text-right font-mono tabular-nums" title={item && s ? "Needed for the season or the robots" : undefined}>
          {item ? (s && s.total > 0 ? formatStock(s.total, s.sheet) : "—") : p.quantity}
        </td>
        <td className="text-right font-mono tabular-nums" title={s && !s.sheet ? `${s.itemName} on the shelf` : undefined}>
          {item && s ? formatStock(s.inStock, s.sheet) : s && !s.sheet ? s.covered : p.stockCount}
        </td>
        <td className="text-right">
          <OrderAmount {...amount} size="sm" />
        </td>
        <td className="text-right font-mono text-ok tabular-nums">{p.unitPrice == null ? "—" : formatPrice(p.unitPrice, currency)}</td>
        <td className="text-right font-mono font-semibold text-ok tabular-nums">{total == null ? "—" : formatPrice(total, currency)}</td>
        <td className="text-xs">
          {(p.cotsLinks ?? []).map((l, i) => (
            <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-accent hover:underline">
              {i > 0 && ", "}
              {siteOf(l)}
            </a>
          ))}
        </td>
        <td>
          {orderList ? <OrderStatusButton part={p} save={saveRow(row)} compact /> : <StatusField part={p} save={saveRow(row)} />}
          {removed && <RemovedButtons removed={removed} compact />}
        </td>
        {onClear && (
          <td>
            <button type="button" onClick={() => onClear(row.members.map((m) => m.id))} className="press rounded p-1 text-subtle hover:text-fg" aria-label={`Clear ${partTitle(p)} from In stock`}>
              <Icon name="close" className="h-4 w-4" />
            </button>
          </td>
        )}
      </tr>
    );
  };
  return (
    <SheetViewport id={orderList ? "cots-order" : "cots"}>
      <table className="data-table cots-table">
        <thead>
          <tr>
            {picking && <th />}
            <th />
            <th className="sheet-name">Part</th>
            <th>Systems</th>
            <th className="text-right">Qty</th>
            <th className="text-right">In stock</th>
            <th className="text-right">To order</th>
            <th className="text-right">Each</th>
            <th className="text-right">Total</th>
            <th>Where to buy</th>
            <th>Status</th>
            {onClear && <th />}
          </tr>
        </thead>
        <tbody>
          {groups.flatMap((g) => {
            const shut = g.foldable && folded.has(g.key);
            const head = g.label ? (
              <tr key={`head:${g.key}`} className="cots-group">
                <th colSpan={columns}>
                  <div className="flex flex-wrap items-center gap-3">
                    {g.foldable ? (
                      <button
                        type="button"
                        onClick={() => setFolded((f) => (f.has(g.key) ? new Set([...f].filter((k) => k !== g.key)) : new Set(f).add(g.key)))}
                        aria-expanded={!shut}
                        className="press flex min-h-9 items-center gap-2 rounded-md pr-2 text-left text-base font-bold text-fg hover:text-accent"
                      >
                        <span className="w-5 text-xl leading-none text-accent">{shut ? "▸" : "▾"}</span>
                        {g.label}
                        {g.sub && <span className="text-xs font-semibold text-subtle">{g.sub}</span>}
                      </button>
                    ) : (
                      <span className="text-base font-bold text-fg">
                        {g.label}
                        {g.sub && <span className="ml-2 text-xs font-semibold text-subtle">{g.sub}</span>}
                        <span className="ml-2 font-mono text-xs text-subtle tabular-nums">{g.rows.length}</span>
                      </span>
                    )}
                    {g.right && <span className="ml-auto flex items-center gap-2">{g.right}</span>}
                  </div>
                </th>
              </tr>
            ) : null;
            return [head, ...(shut ? [] : g.rows.map(row))];
          })}
        </tbody>
      </table>
    </SheetViewport>
  );
}

// A table row's thumbnail: a click opens the part's place in the robot.
function ThumbLocate({ part }: { part: CardPart }) {
  const { robotId } = useBom();
  const [stage, setStage] = useState<StageView | null>(null);
  return (
    <>
      <button type="button" onClick={() => setStage(robotId ? "locate" : "part")} className="press block cursor-zoom-in" aria-label={`Locate ${partTitle(part)} in the robot`}>
        <Thumb part={{ thumbUrl: orderPicture(part) }} dim={dimPicture(part)} size={44} />
      </button>
      {stage && (
        <PartStage
          partId={ownerPartId(part)}
          robotId={robotId ?? null}
          modelKey={part.modelKey}
          name={partTitle(part)}
          view={stage}
          onView={setStage}
          onClose={() => setStage(null)}
        />
      )}
    </>
  );
}
