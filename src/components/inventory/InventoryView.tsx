"use client";

import { useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import {
  adjustStock,
  bulkDeleteItems,
  bulkMoveItems,
  countStock,
} from "@/app/(app)/inventory/actions";
import { Dialog } from "@/components/Dialog";
import { useCan, useManage } from "@/components/shell/ModeContext";
import { useShowPrices } from "@/components/ui/useShowPrices";
import { useEscape } from "@/components/ui/useEscape";
import { holdTarget, useLongPress } from "@/components/ui/longPress";
import { useBoxSelect } from "@/components/ui/useBoxSelect";
import {
  CategoryBoxes,
  pushQuery,
  type BoxCount,
} from "@/components/ui/CategoryBoxes";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { ViewPicker } from "@/components/ui/ViewPicker";
import {
  groupOf,
  isCategoryGroup,
  type CategoryGroupId,
} from "@/config/inventory";
import { getCategory } from "@/lib/inventory/categories";
import {
  hasSeasonNeed,
  missing,
  standing,
  usedByRobots,
  type NeedView,
} from "@/lib/inventory/season";
import { closest, correctQuery, matchesSearch } from "@/lib/inventory/searchWords";
import { elsewhere, heldUnits } from "@/lib/inventory/counting";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { keepPicks, matchesPicks, specGroups, togglePickIn, type SpecGroup, type SpecPicks } from "@/lib/inventory/specFilters";
import { countItem, stepItem } from "@/lib/inventory/variantStock";
import { inCondition, variantConds } from "@/lib/inventory/variants";
import { safeAction } from "@/lib/safeAction";
import { AddBox, haloItem, type AddBoxHandle } from "./AddBox";
import { RecentActions } from "@/components/actions/RecentActions";
import type { RecentAction } from "@/lib/data/actions";
import { useInventoryPopup } from "./InventoryPopup";
import type { CountTold } from "./CountQuestion";
import { ItemListRow } from "./ItemListRow";
import { ItemCard } from "./ItemCard";
import { PlaceStatsContext } from "@/components/map/FindButton";
import { Gradual } from "@/components/ui/Gradual";
import { useById } from "@/components/ui/useById";
import { useSame } from "@/components/ui/useSame";
import { ItemTable } from "./ItemTable";
import { useDesktop, usePhone } from "@/components/ui/usePhone";
import { ScanButton } from "./ScanButton";

import { takeOver } from "./scan/handOver";
import { LocationPicker } from "./LocationPicker";
import { ShopMap } from "@/components/map/ShopMap";
import { placeStats } from "@/components/map/stats";
import { inPlace, placeIndex, placeWord, zoneColor, zoneOf } from "@/lib/inventory/places";
import type { Condition, Item, Lookups } from "./types";
import { Notice } from "@/components/ui/Notice";
import { askConfirm } from "@/components/ui/useConfirm";
import type { MemberOption } from "@/lib/data/lends";
import { CustomPartWindow, LendWindow, type CustomPhoto } from "./lending/LendWindow";
import { FindBox } from "@/components/find/FindBox";
import { LendingBox, type LendingSummary } from "./lending/LendingBox";

// Lend to team's picking (Harel, 2026-12-04): `target` is the lend the open card's + adds to (null:
// a new lend). `direction` "in": Lend to us (Harel, 2026-12-17), what another team lends us: any
// count of any item, and New item for what the shelf has never had. `projects`: Lend to project.
export type LendPick = { target: { id: string; team: string } | null; members: MemberOption[]; direction: "out" | "in"; projects?: string[] };

export type InventoryScope =
  | { kind: "home" }
  | { kind: "category" | "location" | "condition"; id: string };


// The Inventory pages' body. Home: the add / search box, the Short for Season / Short for Robots
// toggles, then the group boxes (a group opens its category boxes). A toggle (?view=) turns home
// into that view's cards in place, coloured red / orange / green and narrowed by the boxes. A
// category, location or condition page: the item cards, filtered by the same box (which also
// knows location names) and by condition and location. Edit mode adds Move
// beside the heading; categories, locations and conditions are edited on the Settings page.
export function InventoryView({
  items: sentItems,
  scope,
  actions,
  lend,
  lending: lendingSummary,
  find,
  ...sentLookups
}: Lookups & {
  items: Item[];
  scope: InventoryScope;
  actions?: RecentAction[];
  // Lend to team: the page picks items to lend instead (search, boxes and filters as usual; a card
  // tap or its + picks it, the bar's Next opens the lend window).
  lend?: LendPick;
  // Home's Lent items box, at the bottom.
  lending?: LendingSummary;
  find?: { played: { points: number; outOf: number } | null };
}) {
  // A refresh after a save sends everything again: what didn't change stays the same objects.
  const items = useSame(sentItems);
  const lookups = useSame(sentLookups);
  const { openItem } = useInventoryPopup();
  const { conditions, locations, categories } = lookups;
  const [q, setQ] = useState("");
  // Items added on this visit, newest first, stay on top of the list until the page is left. A
  // just-added item glows warm yellow until the next click or tap anywhere, then the light fades
  // (Harel, 2026-10-29).
  const [added, setAdded] = useState<string[]>([]);
  const [lit, setLit] = useState<string[]>([]);
  const [fading, setFading] = useState<string[]>([]);
  const onAdded = (id: string) => {
    setAdded((a) => [id, ...a.filter((x) => x !== id)]);
    setLit((l) => [id, ...l.filter((x) => x !== id)]);
  };
  useEffect(() => {
    if (!lit.length) return;
    const off = () => {
      setFading(lit);
      setLit([]);
      setTimeout(() => setFading((f) => (f === lit ? [] : f)), 800);
    };
    // Listening starts after the click that added the item.
    const t = setTimeout(() => window.addEventListener("pointerdown", off, { once: true }), 0);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", off);
    };
  }, [lit]);
  const saving = (id: string) => id.startsWith("new:");
  const glowOf = (id: string) => (lit.includes(id) || saving(id) ? "lit" : fading.includes(id) ? "fade" : undefined);
  const phone = usePhone();
  const addBox = useRef<AddBoxHandle>(null);
  const [conditionId, setConditionId] = useState("");
  // All items' season filter (Harel, 2026-11-13): one season's items, without their now-identical tag.
  const [season, setSeason] = useState<"" | Item["seasonTag"]>("");
  // A category's spec filter picks (ID 8, Type Flanged...), forgotten on another category.
  const [specPick, setSpecPick] = useState<{ cat: string; picks: SpecPicks } | null>(null);
  // The location filter lives in the URL (?loc=), so the workshop map and the card tags share
  // it on every Inventory page, and Back steps out of it.
  const params = useSearchParams();
  const locationId = params.get("loc") ?? "";
  const setLocationId = (id: string) => pushQuery({ loc: id || null });
  // The Added popup's arrow from another page lands here with ?added=<id>: the item is lit,
  // scrolled to the middle of the screen, and the param leaves the URL (Harel, 2026-11-03).
  // An item window's arrow does the same with ?goto=<id>, without listing it as added.
  const goto = params.get("goto");
  const addedParam = params.get("added") ?? goto;
  useEffect(() => {
    if (!addedParam) return;
    if (goto) setLit((l) => [addedParam, ...l.filter((x) => x !== addedParam)]);
    else onAdded(addedParam);
    const url = new URL(window.location.href);
    url.searchParams.delete("added");
    url.searchParams.delete("goto");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    let tries = 0;
    let frame = 0;
    const find = () => {
      const el = document.querySelector(`[data-item="${CSS.escape(addedParam)}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        return haloItem(el);
      }
      if (++tries < 300) frame = requestAnimationFrame(find);
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [addedParam, goto]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Move: taps select cards, the bar at the bottom acts on them. On a phone a long press
  // on an item selects it and opens the same bar with Edit, Move and Delete (Harel, 2026-11-12).
  const edit = useManage();
  // Prices on the cards and in the table, remembered on this device (Harel, 2026-12-27).
  const [prices, setPrices] = useShowPrices();
  // Every team member gets the long-press bar: Edit and Move are work, Delete is discard; the
  // Move button by the heading stays admin-only (Harel, 2026-11-19), and has no Delete beside it (2026-12-28).
  const tidy = useCan("work");
  const discard = useCan("discard");
  const [picking, setPicking] = useState<"select" | "move" | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveCat, setMoveCat] = useState("");
  const [moveLoc, setMoveLoc] = useState(""); // "" keep, "none" clear, else a location id
  const selecting = tidy && !lend ? picking : null;
  // Lend to team: each picked item and how many of it go.
  const lendMode = !!lend;
  const borrow = lend?.direction === "in";
  // Something new from the Scan beside the search (scan/handOver.ts); picking for a lend has its own add.
  useEffect(() => (lendMode ? undefined : takeOver((draft) => addBox.current?.start(draft))), [lendMode]);
  const router = useRouter();
  const [lendPicks, setLendPicks] = useState<Map<string, number>>(new Map());
  // Lend to us: items made here with New item (their own rows on the borrow; once all given back
  // the team is asked to keep them at 0 or delete them).
  const [madeIds, setMadeIds] = useState<Set<string>>(new Set());
  const [lendOpen, setLendOpen] = useState(false);
  // Custom parts: lent by name, not on the shelf (Harel, 2026-12-04).
  const [customs, setCustoms] = useState<{ id: string; name: string; count: number; photo: CustomPhoto | null }[]>([]);
  const [customOpen, setCustomOpen] = useState(false);
  const setCustomCount = (id: string, n: number) => setCustoms((c) => (n <= 0 ? c.filter((x) => x.id !== id) : c.map((x) => (x.id === id ? { ...x, count: n } : x))));
  const pickedCount = lendPicks.size + customs.length;
  const pickedParts = [...lendPicks.values()].reduce((a, b) => a + b, 0) + customs.reduce((a, c) => a + c.count, 0);
  const BORROW_MAX = 100000;
  const lendMax = (i: Item) => (i.sheet || i.station ? 0 : borrow ? BORROW_MAX : leftOnShelf(i)); // what systems hold isn't here to lend
  const setLendCount = (id: string, n: number) =>
    setLendPicks((m) => {
      const next = new Map(m);
      const item = items.find((i) => i.id === id);
      // A borrow's just-made item may not be in the list yet.
      const max = item ? lendMax(item) : borrow ? BORROW_MAX : 0;
      const count = Math.max(0, Math.min(n, max));
      if (count > 0) next.set(id, count);
      else next.delete(id);
      return next;
    });
  // A tap on the card picks one, or drops it when picked; + / − step it.
  const lendFor = useById((id) => setLendCount(id, lendPicks.get(id) ? 0 : 1));
  const stepLendFor = useById((id, d: -1 | 1) => setLendCount(id, (lendPicks.get(id) ?? 0) + d));

  const uncounted = variantConds(lookups.conditions);
  // Stock steps, and an item being added (on top, glowing, until its save comes back).
  const [optimistic, addOptimistic] = useOptimistic(
    items,
    (state, change: { id: string; delta: number; size?: string; variantId?: string } | { id: string; count: number; told: CountTold } | { add: Item }) =>
      "add" in change
        ? [change.add, ...state]
        : state.map((i) =>
            i.id === change.id
              ? { ...i, ...("count" in change ? countItem(i, change.count + elsewhere(heldUnits(i), change.told.answer), uncounted) : stepItem(i, change.delta, change.size, change.variantId, uncounted)) }
              : i,
          ),
  );
  const [busy, startTransition] = useTransition();
  // `variantId`: the variant of an item with variants the card's popup picked.
  const step = (id: string, delta: number, size?: string, variantId?: string) =>
    startTransition(async () => {
      setError(null);
      addOptimistic({ id, delta, size, variantId });
      // A failed save or an offline tap says so; the optimistic step drops with the transition.
      const result = await safeAction(() => adjustStock(id, delta, size, variantId));
      if (result.error) setError(result.error);
    });

  const count = (id: string, amount: number, told: CountTold) =>
    startTransition(async () => {
      setError(null);
      addOptimistic({ id, count: amount, told });
      const result = await safeAction(() => countStock(id, amount, told));
      if (result.error) setError(result.error);
    });

  const stepFor = useById(step);
  const countFor = useById(count);

  const locationName = new Map(locations.map((l) => [l.id, l.name]));
  const locationOf = (i: Item) =>
    i.locationId ??
    lookups.groups.find((g) => g.id === i.groupId)?.locationId ??
    null;
  // The shop map (Harel, 2026-11-14): each zone's and drawer's items, categories and short ones.
  const [mapOpen, setMapOpen] = useState(false);
  const placeById = useMemo(() => placeIndex(locations), [locations]);
  const activeLocation = placeById.get(locationId);
  const inLocation = (i: Item) => !locationId || inPlace(locationOf(i), locationId, placeById);
  const mapStats = useMemo(
    () =>
      placeStats(
        optimistic.map((i) => ({ id: i.id, name: i.name, category: i.category, place: locationOf(i), short: standing(i, "any") === "short" })),
        locations,
        categories,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- locationOf follows the groups
    [optimistic, lookups.groups, locations, categories],
  );
  // On a computer the map sits docked above the page and a tap on its empty floor opens it as a
  // window (like BOM 3D previews); on phones and tablets the Map button opens the window. A place picked there filters the page (?loc=) and
  // shows as a ✕ chip.
  const desktop = useDesktop();
  const pickPlace = (id: string | null) => setLocationId(!id || locationId === id ? "" : id);
  const filterChip = activeLocation && (
    <button
      type="button"
      onClick={() => setLocationId("")}
      className="press flex shrink-0 items-center gap-1.5 rounded-full border border-accent bg-accent px-3 py-1.5 text-xs font-semibold text-white active:scale-[0.98]"
      title="Clear the place filter"
    >
      <span className="h-2.5 w-2.5 rounded-full border border-white/70" style={{ background: zoneColor(zoneOf(activeLocation.id, placeById)) }} />
      {placeWord(activeLocation)} ✕
    </button>
  );
  const mapButton = (
    <div className="flex shrink-0 items-center gap-1.5 self-start">
      {!desktop && (
        <button type="button" onClick={() => setMapOpen(true)} className="btn min-h-12 active:scale-[0.98]" title="Open the shop map">
          <Icon name="map" className="h-4 w-4" /> <span className="max-sm:sr-only">Map</span>
        </button>
      )}
      {filterChip}
    </div>
  );
  const query = q.trim().toLowerCase();
  const searchText = (i: Item) =>
    [
      i.name,
      getCategory(categories, i.category)?.label,
      locationName.get(locationOf(i) ?? ""),
      ...i.cotsLinks.map((l) => l.site),
      ...Object.values(i.specs),
    ].join(" ");
  const inScope = (i: Item) =>
    scope.kind === "category"
      ? i.category === scope.id
      : scope.kind === "location"
        ? inPlace(locationOf(i), scope.id, placeById)
        : scope.kind === "condition"
          ? inCondition(i, scope.id)
          : true;

  // Home's place, kept in the URL: the Short toggle, and the group and category boxes.
  const home = scope.kind === "home";
  const rawView = params.get("view");
  const view: NeedView | null =
    home && (rawView === "season" || rawView === "robots") ? rawView : null;
  const rawGroup = params.get("group");
  const group: CategoryGroupId | null =
    home && rawGroup && isCategoryGroup(rawGroup) ? rawGroup : null;
  // Short for Season / Robots can hold several categories at once (?cat=a,b); otherwise one.
  const cats = group ? (params.get("cat") ?? "").split(",").filter(Boolean) : [];
  const catSet = new Set(cats);
  const cat = cats.length === 1 ? cats[0] : null;
  const groupOfCat = new Map(categories.map((c) => [c.id, c.group]));
  const need: NeedView = view ?? "any";
  const inView = (i: Item) =>
    view === "season"
      ? hasSeasonNeed(i)
      : view === "robots"
        ? usedByRobots(i)
        : true;
  const inBox = (i: Item) =>
    (!group || groupOf(groupOfCat.get(i.category)) === group) &&
    (catSet.size === 0 || catSet.has(i.category));
  const red = (i: Item) => standing(i, need) === "short";

  // In a category: a labeled row of pills per spec field (Bearings: ID, OD, Thick, Type),
  // each showing only the values the other picks leave (Harel, 2026-10-28).
  const focusCat = getCategory(categories, scope.kind === "category" ? scope.id : cat);
  const picks = specPick && specPick.cat === focusCat?.id ? specPick.picks : {};
  const catItems = focusCat ? optimistic.filter((i) => i.category === focusCat.id) : [];
  const specRows = focusCat ? specGroups(focusCat, catItems, picks) : [];
  const togglePick = (fieldId: string, key: string) => {
    if (!focusCat) return;
    setSpecPick({ cat: focusCat.id, picks: keepPicks(focusCat, togglePickIn(picks, fieldId, key)) });
  };
  // The rows fold behind a Filters toggle, closed at first, so the cards start near the top.
  const [filtersOpen, toggleFilters] = useFold("spec-filters", false);
  const inSub = (i: Item) => !focusCat || i.category !== focusCat.id || matchesPicks(i, picks);

  const RANK = { short: 0, ordered: 1, ok: 2 } as const;
  const rankAdded = (i: Item) => {
    if (saving(i.id)) return -1;
    const n = added.indexOf(i.id);
    return n < 0 ? added.length : n;
  };
  const here = optimistic.filter((i) => inScope(i) && inView(i) && inBox(i) && inSub(i) && (!conditionId || inCondition(i, conditionId)) && inLocation(i));
  let hits = query ? here.filter((i) => matchesSearch(searchText(i), query)) : here;
  // Nothing has every word: the same search with its typing mistakes fixed, else the closest items (Harel,
  // 2027-01-02: "like google").
  let meant: string | null = null;
  let near = false;
  if (query && !hits.length && here.length) {
    meant = correctQuery(query, here.map(searchText));
    if (meant) hits = here.filter((i) => matchesSearch(searchText(i), meant!));
    if (!hits.length) {
      hits = closest(here, searchText, meant ?? query);
      near = hits.length > 0;
      meant = null;
    }
  }
  const shown = hits
    .sort((a, b) =>
      view ? RANK[standing(a, view)] - RANK[standing(b, view)] : 0,
    )
    .sort((a, b) => rankAdded(a) - rankAdded(b));
  // Lend to team: a picked category shows its cards at once (there's no category page to go to).
  const boxes = home && !view && !query && !locationId && !(lend && cats.length);
  // In a view, the cards up top are only the ones still short or on order; every other item of
  // the view in the picked group / category box (all of them when none is picked) is in the
  // folded All items, so none shows twice (Harel, 2026-10-28).
  const shownMain = view
    ? shown.filter((i) => standing(i, view) !== "ok")
    : shown;
  const mainIds = new Set(shownMain.map((i) => i.id));
  const inViewAll = view
    ? optimistic.filter(
        (i) =>
          inView(i) &&
          inBox(i) &&
          !mainIds.has(i.id) &&
          (!conditionId || inCondition(i, conditionId)) &&
          inLocation(i),
      )
    : [];
  // Lend to team: a picked category's cards take the boxes' place, under a chip back to them.
  const lendCat = lend && cats.length ? cats.map((c) => getCategory(categories, c)?.label ?? c).join(" + ") : null;
  const showBoxes = home && (!query || !!view) && !lendCat;
  // "Other" gets no box here; its items fold above Recent actions instead (Harel, 2026-10-29).
  const noOther = useMemo(() => categories.filter((c) => c.id !== "other"), [categories]);
  const otherItems = boxes
    ? optimistic.filter((i) => i.category === "other" && inBox(i))
    : [];
  // Home's folded All items: with a group open, only that group's items (Harel, 2026-11-11).
  const allItems = boxes ? optimistic.filter(inBox) : [];

  // Each group's and category's items (in the view, when one is on) and how many are short.
  const counts = useMemo(() => {
    const m = new Map<string, BoxCount>();
    const add = (key: string, short: boolean) => {
      const c = m.get(key) ?? { count: 0, short: 0 };
      c.count++;
      if (short) c.short!++;
      m.set(key, c);
    };
    for (const i of optimistic) {
      if (!inView(i)) continue;
      const short = red(i);
      add(i.category, short);
      add(groupOf(groupOfCat.get(i.category)), short);
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- inView and red follow view
  }, [optimistic, view, categories]);
  const toggles = [
    {
      id: "season" as const,
      title: "Short for Season",
      text: "Items under their Needed for Season count",
      items: optimistic.filter(
        (i) => hasSeasonNeed(i) && missing(i, "season") > 0,
      ),
      // Every item in the view, covered ones too: the category boxes count these, so their sum is
      // bigger than the toggle's number (audit, 2026-11-20).
      inView: optimistic.filter(hasSeasonNeed).length,
    },
    {
      id: "robots" as const,
      title: "Short for Robots",
      text: "Items the active robots need more of than the shelf has",
      items: optimistic.filter((i) => (i.usage?.short ?? 0) > 0),
      inView: optimistic.filter(usedByRobots).length,
    },
  ];

  // Phones: the two selects share their own row, half each.
  // On phones the Condition choice lives in the Filters panel instead of its own select.
  const condFilter: CondFilter | null =
    phone && conditions.length > 0
      ? {
          conditions,
          value: conditionId,
          counts: (focusCat ? catItems : optimistic).reduce<Record<string, number>>((m, i) => {
            for (const id of new Set(i.variants?.length ? i.variants.map((v) => v.conditionId) : [i.conditionId])) if (id) m[id] = (m[id] ?? 0) + 1;
            return m;
          }, {}),
          onChange: setConditionId,
        }
      : null;
  const clearFilters = () => {
    setSpecPick(null);
    if (condFilter) setConditionId("");
  };
  const filters = (
    <div className="hidden w-full gap-2 sm:flex sm:w-auto">
      <select
        value={conditionId}
        onChange={(e) => setConditionId(e.target.value)}
        className="input min-h-12 w-full min-w-0 self-start sm:w-auto"
      >
        <option value="">Any condition</option>
        {conditions.map((c) => (
          <option key={c.id} value={c.id}>
            <span translate="no">{c.label}</span>
          </option>
        ))}
      </select>
    </div>
  );
  const pick = (m: "select" | "move") => {
    setPicking((cur) => (cur === m ? null : m));
    setSelected(new Set());
    setMoveCat("");
    setMoveLoc("");
    setNotice(null);
  };
  useEscape(selecting !== null, () => {
    setPicking(null);
    setSelected(new Set());
  });
  const toggleSelected = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleFor = useById(toggleSelected);
  const done = (r: { error?: string; message?: string }) => {
    if (r.error) return setError(r.error);
    setNotice(r.message ?? null);
    setPicking(null);
    setSelected(new Set());
  };
  // Long press (a finger, or a held mouse on a PC): that item selected, the bar offering Edit /
  // Move / Delete; taps add more.
  const hold = useLongPress<string>({
    enabled: tidy && picking === null && !lendMode,
    mouse: true,
    find: (t, area) => holdTarget(t, area, "[data-item]")?.dataset.item ?? null,
    onHold: (id) => {
      if (saving(id)) return;
      setPicking("select");
      setSelected(new Set([id]));
      setMoveCat("");
      setMoveLoc("");
      setNotice(null);
    },
  });
  // While picking, a long press (or a mouse drag) draws a box; the items it crosses are added
  // (Harel, 2026-11-17).
  const boxRef = useBoxSelect({
    enabled: selecting !== null || lendMode,
    selector: "[data-item]",
    keyOf: (el) => {
      const id = el.dataset.item;
      return id && !saving(id) ? id : null;
    },
    onBox: (ids) =>
      lendMode
        ? setLendPicks((m) => {
            const next = new Map(m);
            for (const id of ids) {
              const item = items.find((i) => i.id === id);
              if (item && lendMax(item) > 0 && !next.has(id)) next.set(id, 1);
            }
            return next;
          })
        : setSelected((s) => new Set([...s, ...ids])),
  });
  const editSelected = () => {
    const id = [...selected][0];
    setPicking(null);
    setSelected(new Set());
    openItem(id, optimistic.find((i) => i.id === id), { edit: true });
  };
  const confirmMove = () => {
    const ids = [...selected];
    const target = {
      ...(moveCat && { category: moveCat }),
      ...(moveLoc && { locationId: moveLoc === "none" ? null : moveLoc }),
    };
    startTransition(async () => {
      setError(null);
      done(await safeAction(() => bulkMoveItems(ids, target)));
    });
  };
  const confirmDelete = async () => {
    const ids = [...selected];
    const used = optimistic.filter(
      (i) => selected.has(i.id) && i.usage?.parts.length,
    ).length;
    const warn = used
      ? `${used} of them ${used === 1 ? "is" : "are"} linked to BOM parts. `
      : "";
    if (
      !(await askConfirm({
        title: `Delete ${ids.length} item${ids.length === 1 ? "" : "s"} from the inventory?`,
        body: `${warn}${ids.length === 1 ? "It stays" : "They stay"} in Settings → Recently deleted for 30 days.`,
        confirm: "Delete",
        danger: true,
      }))
    )
      return;
    startTransition(async () => {
      setError(null);
      done(await safeAction(() => bulkDeleteItems(ids)));
    });
  };

  // Cards | List | Table, remembered in this browser.
  const layoutSaved = useSyncExternalStore(
    foldStore.subscribe,
    () => foldStore.read(LAYOUT_KEY),
    () => null,
  );
  // Lend to team picks on cards, where the + / − sit.
  const layout: Layout = !lendMode && (layoutSaved === "table" || layoutSaved === "list") ? layoutSaved : "cards";
  const setLayout = (l: Layout) => {
    foldMemory.set(LAYOUT_KEY, l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {}
    foldListeners.forEach((fn) => fn());
  };
  // At the search row's right end, the page's top right (Harel, 2026-11-13).
  const layoutSwitch = <ViewPicker label="Show items as" options={LAYOUTS} value={layout} onChange={setLayout} />;

  const grid = (list: Item[], cardView: NeedView = need, hideSeason = false) =>
    layout === "table" ? (
      <div className="hold-area">
      <ItemTable
        items={list}
        categories={categories}
        conditions={conditions}
        locations={locations}
        locationOf={locationOf}
        view={cardView}
        hideCategory={scope.kind === "category" || !!cat}
        hideSeason={hideSeason}
        onStep={step}
        onCount={count}
        hidePrice={prices === "off"}
        selected={selected}
        onToggleSelect={selecting ? toggleSelected : undefined}
        glowOf={glowOf}
      />
      </div>
    ) : layout === "list" ? (
      <div className="list-stack hold-area">
        <Gradual>
        {list.map((item) => (
          <ItemListRow
            key={item.id}
            item={item}
            categories={categories}
            condition={conditions.find((c) => c.id === item.conditionId)}
            location={locations.find((l) => l.id === locationOf(item))}
            conditions={conditions}
            locations={locations}
            onStep={(d, b, v) => step(item.id, d, b, v)}
            onCount={(n, told) => count(item.id, n, told)}
            view={cardView}
            hideCategory={scope.kind === "category" || !!cat}
            hideSeason={hideSeason}
            selected={selected.has(item.id)}
            onToggleSelect={selecting ? () => toggleSelected(item.id) : undefined}
            glow={glowOf(item.id)}
          />
        ))}
        </Gradual>
      </div>
    ) : (
      <PlaceStatsContext.Provider value={mapStats}>
      <div
        className="card-grid hold-area"
        style={{ "--card-min": "220px" } as React.CSSProperties}
      >
        <Gradual>
        {list.map((item) => (
          <ItemCard
            key={item.id}
            item={item}
            categories={categories}
            condition={conditions.find((c) => c.id === item.conditionId)}
            conditions={conditions}
            location={locations.find((l) => l.id === locationOf(item))}
            locations={locations}
            view={cardView}
            onStep={stepFor(item.id)}
            hidePrice={prices === "off"}
            onCount={countFor(item.id)}
            hideCategory={scope.kind === "category" || !!cat}
            hideSeason={hideSeason}
            selected={lendMode ? lendPicks.has(item.id) : selected.has(item.id)}
            onToggleSelect={
              lendMode ? (lendMax(item) > 0 ? lendFor(item.id) : undefined) : selecting ? toggleFor(item.id) : undefined
            }
            lendCount={lendMode ? (lendPicks.get(item.id) ?? 0) : undefined}
            borrow={borrow}
            onLendStep={lendMode ? stepLendFor(item.id) : undefined}
            glow={glowOf(item.id)}
          />
        ))}
        </Gradual>
      </div>
      </PlaceStatsContext.Provider>
    );
  // Recent actions with each item's picture.
  const recent = (actions ?? []).map((a) => ({
    ...a,
    thumbs: a.thumbs.map((t) => {
      const i = items.find((x) => x.id === t.id);
      return {
        id: t.id,
        name: i?.name ?? "Removed item",
        url: i?.thumbUrl ?? null,
      };
    }),
  }));

  // Select all: the cards on screen (the main list, else every item on home).
  const selectable = boxes ? optimistic : shownMain;

  return (
    <div className={`space-y-4 ${selecting || lendMode ? "hold-area pb-20" : ""}`} {...hold} ref={boxRef}>
      {/* On the heading's own line (Harel, 2026-12-27): pulled up beside it, so they take no row. */}
      {!lendMode && (
        <div className="-mt-[3.25rem] flex justify-end gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setPrices(prices === "on" ? "off" : "on")}
            aria-pressed={prices === "on"}
            aria-label="Show prices"
            title="Show prices"
            className={`btn min-h-9 active:scale-[0.98] ${prices === "on" ? "border-accent text-accent" : "text-muted"}`}
          >
            <span aria-hidden translate="no" className="sm:hidden">$</span>
            <span className="max-sm:hidden">Show prices</span>
          </button>
          {edit && (
            <button type="button" onClick={() => pick("move")} aria-pressed={picking === "move"} className={`btn min-h-9 active:scale-[0.98] max-sm:px-2.5 ${picking === "move" ? "border-accent bg-accent text-white" : ""}`}>
              Move
            </button>
          )}
        </div>
      )}

      {desktop && (
        <ShopMap
          places={locations}
          stats={mapStats}
          selectedId={locationId || null}
          onFilter={pickPlace}
          className="h-[clamp(11rem,26vh,17rem)] w-full"
          onTapEmpty={() => setMapOpen(true)}
        />
      )}

      {/* The search row stays under the top bar while the list scrolls. */}
      {/* On phones the box and Scan get the whole first row and the filters the next. */}
      <div className="sticky top-[var(--topbar-h)] z-20 -mx-2 flex flex-wrap gap-2 bg-ink/95 px-2 py-2 backdrop-blur">
        <div className="flex w-full min-w-0 gap-2 sm:contents">
          {borrow ? (
            <AddBox
              ref={addBox}
              q={q}
              setQ={setQ}
              items={items}
              categories={categories}
              locations={locations}
              conditions={conditions}
              defaultCategory={null}
              placeholder="Find what they're lending us: name, size, bore, vendor…"
              pickHint="click to pick"
              onPick={(id, made) => {
                setLendCount(id, Math.max(lendPicks.get(id) ?? 0, 1));
                if (made) setMadeIds((s) => new Set(s).add(id));
                setQ("");
              }}
              onAdding={(item) => addOptimistic({ add: item })}
            />
          ) : lendMode ? (
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Find what to lend: name, size, bore, vendor…"
              aria-label="Search the shelf"
              className="input min-h-12 min-w-0 flex-1 sm:max-w-xl"
            />
          ) : (<>
          <AddBox
            ref={addBox}
            q={q}
            setQ={setQ}
            items={items}
            categories={categories}
            locations={locations}
            conditions={conditions}
            defaultCategory={scope.kind === "category" ? scope.id : null}
            defaultLocationId={
              scope.kind === "location" ? scope.id : locationId || null
            }
            placeholder={
              scope.kind === "home"
                ? "Do we have it? Name, size, bore, vendor, location…"
                : "Filter by name, size, vendor, location…"
            }
            onAdded={onAdded}
            onAdding={(item) => addOptimistic({ add: item })}
            lineOnPhone={false}
          />
          <ScanButton onCode={setQ} onNew={(over) => addBox.current?.start(over)} items={items} categories={categories} locations={locations} />
          </>)}
          {/* The same Scan picks what goes (Harel, 2026-12-27). A borrow can add an item we never had. */}
          {lendMode && (
            <ScanButton
              onCode={setQ}
              onNew={borrow ? (over) => addBox.current?.start(over) : undefined}
              items={items}
              categories={categories}
              locations={locations}
              pick={{ countOf: (id) => lendPicks.get(id) ?? 0, maxOf: lendMax, onStep: (id, d) => setLendCount(id, (lendPicks.get(id) ?? 0) + d) }}
            />
          )}
          {mapButton}
        </div>
        {!boxes && !showBoxes && filters}
        {!lendMode && <div className="ml-auto self-center max-sm:hidden">{layoutSwitch}</div>}
        {/* On a phone Cards / List sits on the line of "+ Add without searching", not on one of its own (Harel, 2026-12-28). */}
        {!lendMode && (
          <div className="flex w-full items-center justify-between gap-3 sm:hidden">
            {tidy ? (
              <button type="button" onClick={() => addBox.current?.start({ category: scope.kind === "category" ? scope.id : null })} className="min-h-9 text-sm font-medium text-accent">
                + Add without searching
              </button>
            ) : (
              <span />
            )}
            {layoutSwitch}
          </div>
        )}
      </div>

      {/* The shop map as a window: the Map button on phones, a tap on the docked map on a computer.
          "Show these items" filters the page and closes it. */}
      <Dialog
        open={mapOpen}
        onClose={() => setMapOpen(false)}
        width="w-[min(80rem,calc(100vw-1rem))]"
        title={
          <span className="flex items-center gap-2">
            <Icon name="map" className="h-4 w-4 text-accent" /> Shop map
            {filterChip}
          </span>
        }
      >
        {mapOpen && (
          <ShopMap
            places={locations}
            stats={mapStats}
            selectedId={locationId || null}
            find={desktop ? null : locationId || null}
            onFilter={(id) => {
              setMapOpen(false);
              pickPlace(id);
            }}
            className="h-[min(74dvh,46rem)] w-full"
          />
        )}
      </Dialog>

      {error && (
        <Notice tone="error">
          Couldn&apos;t save: {error}
        </Notice>
      )}
      {notice && !error && (
        <Notice tone="success" className="flex items-center gap-2">
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            className="press"
            aria-label="Dismiss"
            onClick={() => setNotice(null)}
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </Notice>
      )}

      {home && (
        <div className="grid grid-cols-2 gap-3">
          {toggles.map((t) => {
            const on = view === t.id;
            const urgent = t.items.some((i) => standing(i, t.id) === "short");
            // Shorter than the group boxes and tinted, so the two toggles read apart from them:
            // Season turns amber when on, Robots rose (Harel, 2026-10-28).
            const tint = on
              ? t.id === "season"
                ? "border-amber-400/70 bg-amber-500/15 ring-1 ring-amber-400/40 hover:border-amber-400"
                : "border-rose-400/70 bg-rose-500/15 ring-1 ring-rose-400/40 hover:border-rose-400"
              : "border-line-strong bg-raised/70 hover:border-sky-400/40";
            return (
              <button
                key={t.id}
                type="button"
                // Leaving the view keeps one category at most (outside it a box picks just one).
                onClick={() => pushQuery({ view: on ? null : t.id, ...(on && cats.length > 1 ? { cat: null } : {}) })}
                aria-pressed={on}
                title={`${t.items.length} short or on order · ${t.inView - t.items.length} covered. The category boxes count all ${t.inView} items in this view.`}
                className={`card-interactive group flex min-w-0 items-center gap-3 p-3 text-left active:scale-[0.98] sm:gap-4 sm:px-4 sm:py-3 ${tint}`}
              >
                <span
                  className={`display font-mono text-3xl tabular-nums sm:text-4xl ${urgent ? "text-bad" : "text-accent"}`}
                >
                  {t.items.length}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block display text-base leading-tight text-fg sm:text-xl">
                    {t.title}
                  </span>
                  <span className="hidden text-xs text-muted sm:block">
                    {on
                      ? `${t.items.length} short or on order · ${t.inView - t.items.length} covered · tap to close`
                      : t.text}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {lendCat && (
        <button type="button" onClick={() => pushQuery({ cat: null })} className="press flex min-h-11 items-center gap-2 rounded-full border border-line-strong bg-surface px-4 text-sm font-semibold active:scale-[0.98]">
          <Icon name="arrow" className="h-4 w-4 rotate-180" /> {lendCat}
          <span className="text-xs font-normal text-muted">· all categories</span>
        </button>
      )}
      {showBoxes && (
        <CategoryBoxes
          categories={noOther}
          counts={counts}
          group={group}
          category={cat}
          picked={view ? catSet : undefined}
          onGroup={(g) => pushQuery({ group: g, cat: null })}
          onCategory={(c) => {
            if (!view || !c) return pushQuery({ cat: c });
            const next = new Set(catSet);
            if (next.has(c)) next.delete(c);
            else next.add(c);
            pushQuery({ cat: [...next].join(",") || null });
          }}
          categoryHref={
            view || lendMode
              ? undefined
              : (id) =>
                  `/inventory/c/${id}${locationId ? `?loc=${locationId}` : ""}`
          }
          route={false}
        />
      )}

      {boxes ? (
        <div className="space-y-4">
          {items.length === 0 && (
            <div className="panel p-6 text-sm text-muted">
              No inventory yet. Add items in the box above.
            </div>
          )}

          {otherItems.length > 0 && (
            <Fold
              id="other-items"
              title={`Other (${otherItems.length})`}
              defaultOpen={false}
            >
              {grid(otherItems)}
            </Fold>
          )}
          {!lendMode && <Fold id="recent" title="Recent actions" defaultOpen={false}>
            {recent.length ? (
              <RecentActions
                actions={recent}
                max={9}
                title={false}
                itemNoun={["item", "items"]}
                onOpen={(a) =>
                  openItem(
                    a.firstPartId,
                    items.find((i) => i.id === a.firstPartId),
                  )
                }
              />
            ) : (
              <p className="text-sm text-muted">
                No inventory changes this week.
              </p>
            )}
          </Fold>}
          {allItems.length > 0 && (
            <Fold id="all" title={`All items (${allItems.length})`}>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {filters}
                <select
                  value={season}
                  onChange={(e) => setSeason(e.target.value as typeof season)}
                  aria-label="Season"
                  className="input min-h-12 w-auto min-w-0 self-start"
                >
                  <option value="">Any season</option>
                  <option value="2026">2026</option>
                  <option value="2027">2027</option>
                </select>
                {condFilter && <SpecFilterBar rows={[]} picks={{}} cond={condFilter} open={filtersOpen} onToggle={toggleFilters} onPick={togglePick} onClear={clearFilters} />}
              </div>
              {filtersOpen && condFilter && (
                <div className="mb-3">
                  <SpecFilterRows rows={[]} picks={{}} cond={condFilter} onPick={togglePick} />
                </div>
              )}
              {grid(
                allItems.filter(
                  (i) =>
                    (!conditionId || inCondition(i, conditionId)) &&
                    (!season || i.seasonTag === season) &&
                    inLocation(i),
                ),
                need,
                !!season,
              )}
            </Fold>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="font-mono tabular-nums">
              {shownMain.length} item{shownMain.length === 1 ? "" : "s"}
            </span>
            {(specRows.length > 0 || condFilter) && <SpecFilterBar rows={specRows} picks={picks} cond={condFilter} open={filtersOpen} onToggle={toggleFilters} onPick={togglePick} onClear={clearFilters} />}
            {showBoxes && filters}
          </div>
          {filtersOpen && (specRows.length > 0 || condFilter) && <SpecFilterRows rows={specRows} picks={picks} cond={condFilter} onPick={togglePick} />}
          {near && <p className="text-sm text-muted">Nothing has all of these words. The closest:</p>}
          {meant && (
            <p className="text-sm text-muted">
              Nothing is spelled that way. Showing <b translate="no" className="text-fg-2">{meant}</b>
            </p>
          )}
          {shownMain.length === 0 ? (
            <div className="panel p-6 text-sm text-muted">
              {query
                ? "Nothing matches that."
                : view && shown.length
                  ? "Nothing is short here: everything is covered."
                  : view === "season"
                    ? "No item has a Needed for Season count here. Set one in an item's window."
                    : view === "robots"
                      ? "No item here is used by an active robot."
                      : "No items here yet."}
            </div>
          ) : view ? (
            // The short and on-order items fold like All items below, closed at first (Harel, 2026-10-28).
            <Fold
              id={`short-in-${view}`}
              title={`${view === "season" ? "Short for Season" : "Short for Robots"} (${shownMain.length})`}
              defaultOpen={false}
            >
              {grid(shownMain)}
            </Fold>
          ) : scope.kind === "category" && shownMain.some((i) => i.seasonTag === "2026") ? (
            // A category page keeps last season's items (tagged 2026) folded under this season's,
            // closed at first (Harel, 2026-11-04).
            <>
              {shownMain.some((i) => i.seasonTag !== "2026") && grid(shownMain.filter((i) => i.seasonTag !== "2026"))}
              <div className="pt-2">
                <Fold id={`season-2026-${scope.id}`} title={`2026 items (${shownMain.filter((i) => i.seasonTag === "2026").length})`} defaultOpen={false}>
                  {grid(shownMain.filter((i) => i.seasonTag === "2026"))}
                </Fold>
              </div>
            </>
          ) : (
            grid(shownMain)
          )}
          {view && inViewAll.length > 0 && (
            // The rest of this view in the picked box stays one tap away, folded (Harel, 2026-10-27).
            <div className="pt-2">
              <Fold
                id={`all-in-${view}`}
                title={`All items (${inViewAll.length})`}
                defaultOpen={false}
              >
                {grid(inViewAll)}
              </Fold>
            </div>
          )}
        </div>
      )}

      {home && boxes && !lendMode && lendingSummary && <LendingBox summary={lendingSummary} />}
      {home && boxes && !lendMode && find && <FindBox played={find.played} />}

      {lend && (
        <div className={`sticky bottom-3 z-30 rounded-xl border bg-surface/95 p-3 shadow-lg backdrop-blur ${borrow ? "border-amber-400/70" : "border-violet-400/60"}`}>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="min-w-0 font-semibold">
              <span className="font-mono tabular-nums">{pickedCount}</span> picked
              {pickedCount > 0 && (
                <span className="text-muted">
                  {" "}
                  · <span className="font-mono tabular-nums">{pickedParts}</span> parts
                </span>
              )}
              {lend.target && <span className="text-muted"> {borrow ? "from" : "for"} {lend.target.team}</span>}
            </span>
            <span className="ml-auto" />
            {borrow ? (
              <button className="btn min-h-11 active:scale-[0.98]" onClick={() => addBox.current?.start({ name: q, nameTouched: !!q })} title="Something the shelf has never had: it's added to Inventory">
                + New item
              </button>
            ) : (
              <button className="btn min-h-11 active:scale-[0.98]" onClick={() => setCustomOpen(true)} title="A part that isn't on the shelf">
                + Custom part
              </button>
            )}
            {pickedCount > 0 && (
              <button
                className="btn min-h-11 active:scale-[0.98]"
                onClick={() => {
                  setLendPicks(new Map());
                  setCustoms([]);
                  setMadeIds(new Set());
                }}
              >
                Clear
              </button>
            )}
            <button className="btn min-h-11 active:scale-[0.98]" onClick={() => router.push(lend.target ? `/inventory/lending?open=${lend.target.id}` : "/inventory/lending")}>
              Cancel
            </button>
            <button className="btn btn-primary min-h-11 active:scale-[0.98]" disabled={!pickedCount} onClick={() => setLendOpen(true)}>
              Next
            </button>
          </div>
        </div>
      )}
      {lend && customOpen && (
        <CustomPartWindow
          onClose={() => setCustomOpen(false)}
          onAdd={(name, count, photo) => {
            setCustoms((c) => [...c, { id: `custom:${Date.now()}`, name, count, photo }]);
            setCustomOpen(false);
          }}
        />
      )}
      {lend && lendOpen && (
        <LendWindow
          mode={lend.target ? "add" : "new"}
          direction={lend.direction}
          lend={lend.target ? { id: lend.target.id, team: lend.target.team, lentOn: "", returnBy: null, note: null, contactId: null } : undefined}
          members={lend.members}
          projects={lend.projects}
          rows={[
            ...[...lendPicks].flatMap(([id, count]) => {
              const i = items.find((x) => x.id === id);
              return i ? [{ id, name: i.name, thumbUrl: i.thumbUrl ?? getCategory(categories, i.category)?.imageUrl ?? null, max: lendMax(i), count, made: madeIds.has(id) }] : [];
            }),
            ...customs.map((c) => ({ id: c.id, name: c.name, thumbUrl: c.photo?.preview ?? null, max: 100000, count: c.count, custom: true, photoKey: c.photo?.key ?? null })),
          ]}
          onCount={(id, n) => (id.startsWith("custom:") ? setCustomCount(id, n) : setLendCount(id, n))}
          onClose={() => setLendOpen(false)}
          onDone={(id) => router.push(id ? `/inventory/lending?open=${id}` : "/inventory/lending")}
        />
      )}

      {selecting && (
        <div className="sticky bottom-3 z-30 rounded-xl border border-line-strong bg-surface/95 p-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-mono font-semibold tabular-nums">
              {selected.size} selected
            </span>
            {selecting === "select" ? (
              <>
                <span className="ml-auto" />
                <button
                  className="btn min-h-11 active:scale-[0.98]"
                  disabled={selected.size !== 1}
                  title={selected.size === 1 ? undefined : "Edit works on one item at a time"}
                  onClick={editSelected}
                >
                  <Icon name="pencil" className="h-4 w-4" /> Edit
                </button>
                <button
                  className="btn min-h-11 active:scale-[0.98]"
                  disabled={selected.size === 0}
                  onClick={() => setPicking("move")}
                >
                  Move
                </button>
                {discard && (
                  <button
                    className="btn min-h-11 text-bad active:scale-[0.98]"
                    disabled={busy || selected.size === 0}
                    onClick={confirmDelete}
                  >
                    Delete
                  </button>
                )}
              </>
            ) : (
              <>
                <select
                  value={moveCat}
                  onChange={(e) => setMoveCat(e.target.value)}
                  className="input min-h-11 w-auto py-1.5 text-sm"
                  aria-label="Move to category"
                >
                  <option value="">Category: keep</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      <span translate="no">{c.label}</span>
                    </option>
                  ))}
                </select>
                <LocationPicker
                  locations={locations}
                  value={moveLoc && moveLoc !== "none" ? moveLoc : null}
                  onChange={(id) => setMoveLoc(id ?? "")}
                  choices={[
                    { value: "", label: "Keep location" },
                    { value: "none", label: "No location" },
                  ]}
                  ariaLabel="Move to location"
                  className="input min-h-11 w-auto py-1.5 text-left text-sm active:scale-[0.98]"
                >
                  {moveLoc === "none"
                    ? "No location"
                    : (locations.find((l) => l.id === moveLoc)?.name ?? "Location: keep")}
                </LocationPicker>
                <span className="ml-auto" />
                <button
                  className="btn-primary min-h-11 active:scale-[0.98]"
                  disabled={
                    busy || selected.size === 0 || (!moveCat && !moveLoc)
                  }
                  onClick={confirmMove}
                >
                  ✓ Confirm move
                </button>
              </>
            )}
            <button
              className="btn min-h-11"
              onClick={() => setSelected(new Set(selectable.map((i) => i.id)))}
            >
              Select all
            </button>
            <button className="btn min-h-11" onClick={() => pick(selecting)}>
              Cancel
            </button>
          </div>
        </div>
      )}

    </div>
  );
}

type Layout = "cards" | "list" | "table";
const LAYOUT_KEY = "orbit-inventory-layout";
const LAYOUTS: { value: Layout; label: string }[] = [
  { value: "cards", label: "Cards" },
  { value: "list", label: "List" },
  { value: "table", label: "Table" },
];

// A home section that opens and closes; each browser remembers which are open.
const foldListeners = new Set<() => void>();
const foldMemory = new Map<string, string>(); // still works when the browser won't store
const foldStore = {
  subscribe: (fn: () => void) => {
    foldListeners.add(fn);
    return () => foldListeners.delete(fn);
  },
  read: (key: string) => {
    if (foldMemory.has(key)) return foldMemory.get(key)!;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
};

// Open or closed, remembered by this browser under `orbit-inventory-fold-<id>`.
function useFold(id: string, defaultOpen: boolean): [boolean, () => void] {
  const key = `orbit-inventory-fold-${id}`;
  const saved = useSyncExternalStore(
    foldStore.subscribe,
    () => foldStore.read(key),
    () => null,
  );
  const open = saved === null ? defaultOpen : saved === "1";
  const toggle = () => {
    foldMemory.set(key, open ? "0" : "1");
    try {
      localStorage.setItem(key, open ? "0" : "1");
    } catch {}
    foldListeners.forEach((fn) => fn());
  };
  return [open, toggle];
}

function Fold({
  id,
  title,
  defaultOpen = false,
  children,
}: {
  id: string;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, toggle] = useFold(id, defaultOpen);
  return (
    <section className="panel">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="press flex min-h-14 w-full items-center gap-2 px-4 text-left"
      >
        <Icon
          name="chevron"
          className={`h-4 w-4 text-subtle transition-transform ${open ? "rotate-90" : ""}`}
        />
        <span className="text-lg font-semibold">{title}</span>
      </button>
      {open && <div className="px-4 pb-4">{children}</div>}
    </section>
  );
}

// The Filters toggle on the item count row. Closed, the picks in use sit next to it (✕ removes
// one) with Clear, so the list never filters without showing why (Harel, 2026-10-28).
type CondFilter = { conditions: Condition[]; value: string; counts: Record<string, number>; onChange: (id: string) => void };

function SpecFilterBar({
  rows,
  picks,
  cond,
  open,
  onToggle,
  onPick,
  onClear,
}: {
  rows: SpecGroup[];
  picks: SpecPicks;
  cond: CondFilter | null;
  open: boolean;
  onToggle: () => void;
  onPick: (fieldId: string, key: string) => void;
  onClear: () => void;
}) {
  const active = rows.flatMap((g) => g.values.filter((x) => picks[g.field.id]?.includes(x.key)).map((v) => ({ g, v })));
  const activeCond = cond?.conditions.find((c) => c.id === cond.value);
  const total = active.length + (activeCond ? 1 : 0);
  return (
    <>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className={`press inline-flex min-h-9 items-center gap-1 rounded-full border pr-3 pl-1.5 text-xs font-semibold transition-colors duration-150 hover:border-sky-400/40 ${total ? "border-accent text-accent" : "border-line-strong text-fg-2"}`}
      >
        <Chevron open={open} small className="hover:bg-transparent" />
        Filters
        {total > 0 && <span className="ml-0.5 rounded-full bg-accent px-1.5 font-mono text-[0.625rem] text-white tabular-nums">{total}</span>}
      </button>
      {!open &&
        active.map(({ g, v }) => (
          <button
            key={`${g.field.id}:${v.key}`}
            type="button"
            onClick={() => onPick(g.field.id, v.key)}
            title={`Remove ${g.label}: ${v.label}`}
            className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-accent bg-accent px-3 text-xs font-semibold text-white"
          >
            <span translate="no" className="text-[0.625rem] tracking-wider uppercase opacity-75">{g.label}</span>
            <span translate="no">{v.label}</span>
            <Icon name="close" className="h-3 w-3" />
          </button>
        ))}
      {!open && cond && activeCond && (
        <button
          type="button"
          onClick={() => cond.onChange("")}
          title={`Remove Condition: ${activeCond.label}`}
          className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-accent bg-accent px-3 text-xs font-semibold text-white"
        >
          <span className="text-[0.625rem] tracking-wider uppercase opacity-75">Condition</span>
          <span translate="no">{activeCond.label}</span>
          <Icon name="close" className="h-3 w-3" />
        </button>
      )}
      {total > 0 && (
        <button type="button" onClick={onClear} className="press min-h-9 px-1 text-xs font-semibold text-accent hover:underline">
          Clear
        </button>
      )}
    </>
  );
}

// The open filters: a labeled row per field. A row with more than ROW_MAX values shows the
// first ones (and its pick) with "+N more"; its label folds it back.
const ROW_MAX = 10;
function SpecFilterRows({ rows, picks, cond, onPick }: { rows: SpecGroup[]; picks: SpecPicks; cond: CondFilter | null; onPick: (fieldId: string, key: string) => void }) {
  const [wide, setWide] = useState<Set<string>>(new Set());
  const flip = (id: string) =>
    setWide((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <div className="space-y-1.5">
      {cond && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="w-full shrink-0 text-[0.625rem] font-semibold tracking-wider text-subtle uppercase sm:w-20">Condition</span>
          {cond.conditions.map((c) => (
            <SubPill key={c.id} on={cond.value === c.id} onClick={() => cond.onChange(cond.value === c.id ? "" : c.id)}>
              <span translate="no">{c.label}</span>
              <span className="ml-1.5 font-mono text-[0.625rem] tabular-nums opacity-60">{cond.counts[c.id] ?? 0}</span>
            </SubPill>
          ))}
        </div>
      )}
      {rows.map((g) => {
        const long = g.values.length > ROW_MAX;
        const all = !long || wide.has(g.field.id);
        const shown = all ? g.values : g.values.filter((v, i) => i < ROW_MAX || !!picks[g.field.id]?.includes(v.key));
        return (
          <div key={g.field.id} className="flex flex-wrap items-center gap-1.5">
            {long ? (
              <button
                type="button"
                onClick={() => flip(g.field.id)}
                aria-expanded={all}
                className="press flex w-full shrink-0 items-center gap-0.5 text-left text-[0.625rem] font-semibold tracking-wider text-subtle uppercase hover:text-fg sm:w-20"
              >
                <span translate="no">{g.label}</span>
                <Icon name="chevron" className={`h-3 w-3 transition-transform duration-150 ${all ? "rotate-90" : ""}`} />
              </button>
            ) : (
              <span translate="no" className="w-full shrink-0 text-[0.625rem] font-semibold tracking-wider text-subtle uppercase sm:w-20">{g.label}</span>
            )}
            {shown.map((v) => (
              <SubPill key={v.key} on={!!picks[g.field.id]?.includes(v.key)} onClick={() => onPick(g.field.id, v.key)}>
                <span translate="no">{v.label}</span>
                <span className="ml-1.5 font-mono text-[0.625rem] tabular-nums opacity-60">{v.count}</span>
              </SubPill>
            ))}
            {long && (
              <button type="button" onClick={() => flip(g.field.id)} className="press min-h-9 px-2 font-mono text-xs font-semibold text-accent tabular-nums hover:underline">
                {all ? "Show less" : `+${g.values.length - shown.length} more`}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SubPill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`press inline-flex min-h-9 items-center rounded-full border px-3 text-xs font-semibold transition-colors duration-150 ${on ? "border-accent bg-accent text-white" : "border-line-strong text-fg-2 hover:border-sky-400/40 hover:text-fg"}`}
    >
      {children}
    </button>
  );
}
