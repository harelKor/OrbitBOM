"use client";

import { CALL_COSTS, costHint } from "@/config/callCosts";
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { readProductLink, saveItem, type ItemInput } from "@/app/(app)/inventory/actions";
import { useRouter } from "next/navigation";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { Icon } from "@/components/ui/Icon";
import { peekProps, usePeek } from "@/components/ui/longPress";
import { usePhone } from "@/components/ui/usePhone";
import { guessCategory } from "@/config/inventory";
import { buildName, getCategory, rawSizeProblem } from "@/lib/inventory/categories";
import { showProblem } from "@/components/ui/useConfirm";
import type { Offer, ProductGroup } from "@/lib/inventory/productGroups";
import { parseQuick } from "@/lib/inventory/quick";
import { matchesSearch } from "@/lib/inventory/searchWords";
import { placeIndex, placeName } from "@/lib/inventory/places";
import { formatStock, isSheetGoods, parseStock } from "@/lib/inventory/stock";
import { FindButton } from "@/components/map/FindButton";
import { useInventoryPopup } from "./InventoryPopup";
import { ItemForm, categoryLocation, emptyDraft, type Draft } from "./ItemForm";
import type { Condition, InvCategory, Item, Location } from "./types";
import { safeAction } from "@/lib/safeAction";

// Opens the add form from outside the box: the phone's Scan fills it with what it recognised.
export type AddBoxHandle = { start: (over: Partial<Draft>) => void };

type Found = { q: string; groups: ProductGroup[]; elsewhere: { name: string; url: string }[]; web?: "offer" | "used-up" | null };

export const isLink = (s: string) => /^https?:\/\/\S+\.\S+/i.test(s.trim());

// The stores, asked through a GET route rather than a server action: the browser runs server
// actions one at a time, so a slow store search held up saving an item for seconds.
// `web`: the wider web too, only when the member asks (it spends the day's capped Serper credits).
export async function searchStores(q: string, signal: AbortSignal, web = false): Promise<Omit<Found, "q">> {
  const res = await fetch(`/api/inventory/search?q=${encodeURIComponent(q)}${web ? "&web=1" : ""}`, { signal });
  if (!res.ok) return { groups: [], elsewhere: [] };
  return res.json();
}

// The one box at the top of Inventory. In View mode it filters the shelf ("Do we have it?"). In
// Edit mode it also adds: as you type, items already on the shelf, products from the team's
// stores (the same product from several stores is one row, pick the store), smart typing
// ("36t htd 1/2 hex pulley"; when every word was understood, one click saves it, "Customize specs…"
// opens the form instead), else one "+ Create" for the typed name. Enter only confirms the search.
// A pasted product link is read from the page. The add form opens under the box and stays put for
// the next item; on phones the results take the whole width and the form is a bottom sheet.
export function AddBox({
  ref,
  q,
  setQ,
  items,
  categories,
  locations,
  conditions,
  defaultCategory,
  defaultLocationId = null,
  placeholder,
  onPick,
  pickHint = "click to link",
  newStock = "0",
  floating = false,
  loading = false,
  onAdded,
  onAdding,
  searchFor,
  lineOnPhone = true,
}: {
  ref?: React.Ref<AddBoxHandle>;
  q: string;
  setQ: (q: string) => void;
  items: Item[];
  categories: InvCategory[];
  locations: Location[];
  conditions: Condition[];
  defaultCategory: string | null;
  defaultLocationId?: string | null;
  placeholder: string;
  onPick?: (itemId: string, made?: boolean) => void; // a part's details window: an item picked or added links the part to it (`made`: just added)
  pickHint?: string; // what a click on a shelf result does, with onPick
  floating?: boolean; // the results float over the window the box is in (a part's details window), not inside it
  loading?: boolean; // the shelf's items are still on their way
  newStock?: string; // what a new item starts with in stock ("0", Harel 2026-10-29)
  onAdded?: (itemId: string) => void; // Inventory: a new item goes to the top of the list with a glow (the banner's jump icon lights it again)
  onAdding?: (item: Item) => void; // Inventory: shows the item at once while it saves (call it inside the save's transition)
  searchFor?: string; // a part's details window: a Search "<part name>" chip fills the box with it and opens the results
  lineOnPhone?: boolean; // false: the page shows "+ Add without searching" itself on a phone (Inventory)
}) {
  // Any team adds items; without a team it is only a search box.
  const edit = useCan("work");
  const { openItem } = useInventoryPopup();
  const router = useRouter();
  const [focus, setFocus] = useState(false);
  const [found, setFound] = useState<Found | null>(null);
  const [searching, setSearching] = useState(false);
  const search = useRef<AbortController | null>(null);
  const stopSearch = () => {
    search.current?.abort();
    search.current = null;
    setSearching(false);
  };
  const [reading, startRead] = useTransition();
  const [readError, setReadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  useHelpTopic("add-item", !!draft);
  const [saved, setSaved] = useState<{ id: string; name: string; category: string | null; draft: Draft; message?: string } | null>(null);
  const [, startSave] = useTransition();
  const box = useRef<HTMLInputElement>(null);
  const phone = usePhone();

  const query = q.trim();
  const link = isLink(query);
  const placesById = useMemo(() => placeIndex(locations), [locations]);
  const quick = !link && query ? parseQuick(query, categories) : null;
  const quickCat = getCategory(categories, quick?.categoryId);
  const quickName = quickCat && quick && Object.keys(quick.specs).length ? buildName(quickCat, quick.specs) : "";
  const quickWhole = !!quickName && quick!.left.length === 0;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const textOf = (i: Item) => `${i.name} ${Object.values(i.specs).join(" ")}`;
  const plain = query && !link ? items.filter((i) => words.every((w) => textOf(i).toLowerCase().includes(w))) : [];
  // After the ones with those very words, the shop's other words for it, in Hebrew too.
  const other = !query || link ? [] : items.filter((i) => !plain.includes(i) && matchesSearch(`${textOf(i)} ${getCategory(categories, i.category)?.label ?? ""}`, query));
  const onShelf = [...plain, ...other].slice(0, 40);

  // Stores are asked only after a pause in typing, never while the page renders. A search still
  // running is dropped when the typing changes or an item is added.
  useEffect(() => {
    if (!edit || link || query.length < 3 || draft) return;
    const t = setTimeout(() => {
      search.current?.abort();
      const c = new AbortController();
      search.current = c;
      setSearching(true);
      searchStores(query, c.signal)
        .then((r) => setFound({ q: query, ...r }))
        .catch(() => {})
        .finally(() => {
          if (search.current === c) {
            search.current = null;
            setSearching(false);
          }
        });
    }, 450);
    return () => {
      clearTimeout(t);
      search.current?.abort();
    };
  }, [edit, link, query, draft]);
  const products = found?.q === query ? found : null;
  // "Search the web": the same search with the wider web, on a tap.
  const searchWeb = () => {
    search.current?.abort();
    const c = new AbortController();
    search.current = c;
    setSearching(true);
    searchStores(query, c.signal, true)
      .then((r) => setFound({ q: query, ...r }))
      .catch(() => {})
      .finally(() => {
        if (search.current === c) {
          search.current = null;
          setSearching(false);
        }
      });
  };

  const start = (over: Partial<Draft>) => {
    stopSearch();
    const cat = getCategory(categories, over.category ?? null);
    setDraft(emptyDraft({ inStock: newStock, locationId: defaultLocationId ?? categoryLocation(cat, items), locationTouched: !!defaultLocationId, ...over }));
    setSaved(null);
    setFocus(false);
  };
  useImperativeHandle(ref, () => ({ start }));
  const fromOffer = (group: ProductGroup, offer: Offer) => {
    const parsed = parseQuick(offer.title, categories);
    const category = parsed?.categoryId ?? guessCategory(offer.title, categories.map((c) => c.id)) ?? defaultCategory;
    start({ category, specs: parsed?.specs ?? {}, name: offer.title, nameTouched: true, links: [{ url: offer.url, site: offer.vendor }], price: offer.price, imageUrl: offer.image ?? group.image });
  };
  const readLink = () =>
    startRead(async () => {
      setReadError(null);
      const r = await safeAction(() => readProductLink(query));
      if (r.product) {
        const p = r.product;
        fromOffer({ title: p.title, image: p.image, offers: [] }, { vendor: p.site, url: p.url, title: p.title, image: p.image, price: p.price });
      } else {
        setReadError(r.error ?? null);
        start({ category: defaultCategory, links: [{ url: query }] });
      }
    });
  // Adding is instant: the results close, the box clears and the item shows at the top of the list
  // with its glow while it saves; a failed save puts the form back with the error.
  const add = (input: ItemInput, draft: Draft, retry: Draft | null) => {
    // Raw Stock sizes: X, Y and the wall filled in, Y no bigger than X (Harel, 2026-11-24): a popup
    // says what's wrong, nothing saves.
    const sizeProblem = rawSizeProblem(getCategory(categories, input.category ?? null), input.specs ?? {});
    if (sizeProblem) return void showProblem("Check the size", sizeProblem);
    stopSearch();
    setReadError(null);
    setDraft(null);
    setFocus(false);
    setQ("");
    const cat = getCategory(categories, input.category ?? null);
    const sheet = !!cat?.sheet;
    startSave(async () => {
      onAdding?.({
        id: `new:${Date.now()}`,
        variants: [],
        name: input.name,
        groupId: null,
        pieces: {},
        category: input.category ?? "",
        categorySet: input.category ?? null,
        specs: input.specs ?? {},
        cotsLinks: input.links ?? [],
        conditionId: input.conditionId ?? null,
        locationId: input.locationId ?? null,
        inStock: parseStock(input.inStock ?? "0", sheet) ?? 0,
        seasonNeed: null,
        seasonNeedNew: null,
        newStock: 0,
        seasonTag: "2027",
        note: null,
        price: input.price ?? null,
        usage: null,
        openOrder: null,
        sheet,
        thumbUrl: draft.photo?.preview ?? input.imageUrl ?? null,
      });
      const r = await safeAction(() => saveItem(null, input));
      if (r.error || !r.id) {
        setReadError(r.error ?? "Couldn't save.");
        if (retry) setDraft(retry);
        return;
      }
      if (onPick) return onPick(r.id, true);
      setSaved({ id: r.id, name: input.name, category: input.category || draft.category, draft, message: r.message });
      onAdded?.(r.id);
    });
  };
  // The whole line was understood: save it as it is, on the category's shelf.
  const quickSave = () => {
    const draft = emptyDraft({ category: quickCat!.id, specs: quick!.specs, locationId: defaultLocationId ?? categoryLocation(quickCat, items) });
    add({ name: quickName, category: draft.category, specs: draft.specs, inStock: newStock, conditionId: null, locationId: draft.locationId, links: [], price: null, imageUrl: null }, draft, null);
  };
  // The add form with what was typed and what it understood; else the page's category.
  const custom = (categoryId: string) =>
    start(Object.keys(quick!.specs).length ? { category: categoryId, specs: quick!.specs } : { category: categoryId, name: query, nameTouched: !!query });
  const createNew = () => (quick ? custom(quick.categoryId) : start({ category: defaultCategory, name: query, nameTouched: true }));

  const open = edit && focus && !!query && !draft;

  // Floating results: fixed in the window's top layer, under the box (or over it when there's
  // more room above), as wide as useful and as tall as the screen allows. On phones the results
  // always float, the whole width of the screen under the box (on Inventory the box shares its
  // row with Scan and Map, Harel 2026-10-29), over a dimmed page that closes them when tapped.
  const label = useRef<HTMLLabelElement>(null);
  const floats = floating || phone;
  const [float, setFloat] = useState<{ host: Element; style: React.CSSProperties } | null>(null);
  useLayoutEffect(() => {
    if (!floats || !open) return;
    const place = () => {
      const el = label.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const vw = window.innerWidth;
      // The keyboard covers the bottom of a phone's screen.
      const vh = window.visualViewport?.height ?? window.innerHeight;
      const width = phone ? vw - 24 : Math.min(Math.max(r.width, 448), vw - 16);
      const left = phone ? 12 : Math.min(Math.max(8, r.right - width), vw - width - 8);
      const below = vh - r.bottom - 14;
      const up = !phone && below < 280 && r.top > below;
      const style: React.CSSProperties = up
        ? { left, width, bottom: vh - r.top + 6, maxHeight: r.top - 14 }
        : { left, width, top: r.bottom + 6, maxHeight: Math.max(below, 200) };
      setFloat({ host: el.closest("dialog") ?? document.body, style });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener("resize", place);
    };
  }, [floats, open, phone]);

  const results = (
    <>
      {link && (
        <Row onClick={readLink} icon="download" title={reading ? "Reading the page…" : "Read this product link"} detail="Name, price and photo from the store's page" />
      )}
      {quickName && (
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1">
            <Row
              onClick={() => (quickWhole ? quickSave() : custom(quick!.categoryId))}
              icon="spark"
              title={`Add “${quickName}”`}
              detail={quickWhole ? `${quickCat!.label} · adds it, ${newStock} in stock` : `${quickCat!.label} · finish the details`}
            />
          </div>
          {quickWhole && (
            <button
              type="button"
              onClick={() => custom(quick!.categoryId)}
              className="press min-h-10 shrink-0 rounded-full border border-line-strong px-3 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-sky-400/40 hover:text-accent active:scale-[0.98]"
            >
              Customize specs…
            </button>
          )}
        </div>
      )}

      {/* A fixed height that scrolls inside (Harel, 2026-11-24): however many shelf items match as
          you type, the products below stay where they are. */}
      {query && !link && (
        <Section title={onPick ? `On the shelf · ${pickHint}` : "Already on the shelf"} bodyClassName="h-52 overflow-y-auto overscroll-contain rounded-xl border border-line">
          {onShelf.length ? (
            onShelf.map((i) => (
              // Where it is too: "where is the 10-32 tap?" is asked here.
              <div key={i.id} className="flex items-center gap-1">
                <Row onClick={() => (onPick ? onPick(i.id) : openItem(i.id, i))} img={i.thumbUrl} icon="box" title={i.name} team detail={[`${formatStock(i.inStock, i.sheet)} ${i.sheet && isSheetGoods(getCategory(categories, i.category)?.label ?? i.name) ? "sheets" : "in stock"}`, placeName(i.locationId, placesById)].filter(Boolean).join(" · ")} />
                {!onPick && <FindButton places={locations} placeId={i.locationId} />}
              </div>
            ))
          ) : (
            <p className="px-2 py-3 text-xs text-muted">{loading ? "Loading…" : "Nothing on the shelf matches."}</p>
          )}
        </Section>
      )}

      {/* One way to create: the understood line above, else the typed name. */}
      {!link && !quickName && (
        <button
          type="button"
          onClick={createNew}
          className="press flex min-h-11 w-full items-center gap-2 rounded-xl border border-dashed border-sky-400/50 bg-sky-500/5 px-3 text-left text-sm font-semibold text-info transition-colors duration-150 hover:border-sky-400 hover:bg-sky-500/10 active:scale-[0.98]"
        >
          <span aria-hidden className="text-base leading-none">+</span>
          <span className="min-w-0 truncate">Create “{query}” as new item</span>
        </button>
      )}

      {!link && query.length >= 3 && (
        <Section title={searching && !products ? "Products · searching the stores…" : "Products"}>
          {products?.groups.length === 0 && <p className="px-2 text-xs text-muted">No store result for that. Try other words, or paste a product link.</p>}
          {products?.groups.map((g) => (
            // The whole row picks the product (the cheapest store with a price); a store button picks that store.
            <div
              key={g.offers[0].url}
              role="button"
              tabIndex={0}
              onClick={() => fromOffer(g, bestOffer(g))}
              onKeyDown={(e) => e.key === "Enter" && fromOffer(g, bestOffer(g))}
              {...peekProps(g.title, g.image, g.offers.map((o) => o.vendor).join(" · "))}
              className="press flex cursor-pointer gap-3 rounded-xl p-2 hover:bg-raised"
            >
              <div className="thumb-well flex h-14 w-14 shrink-0 items-center justify-center rounded-lg">
                {g.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- the store's own picture
                  <img src={g.image} alt="" className="h-full w-full rounded-lg bg-white object-contain" />
                ) : (
                  <Icon name="cart" className="h-6 w-6 text-subtle" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-fg" title={g.title}>
                  {g.title}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {g.offers.map((o) => (
                    <button
                      key={o.url}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        fromOffer(g, o);
                      }} className="press min-h-9 rounded-full border border-line-strong px-3 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent" title={o.title}>
                      {o.vendor}
                      {o.price != null && <span className="ml-1.5 font-mono text-ok tabular-nums">${o.price.toFixed(2)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {products?.web === "offer" && (
            <button
              type="button"
              onClick={searchWeb}
              {...costHint(CALL_COSTS.webSearch)}
              disabled={searching}
              className="press mx-2 mt-1 min-h-9 rounded-full border border-line-strong px-3 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent active:scale-[0.98] disabled:opacity-60"
            >
              {searching ? "Searching the web…" : "Search the web"}
            </button>
          )}
          {products?.web === "used-up" && <p className="px-2 text-xs text-muted">Today&apos;s web searches are used up; try again tomorrow.</p>}
          {products && (
            <p className="px-2 pt-1 text-xs text-muted">
              Also look on{" "}
              {products.elsewhere.map((e, i) => (
                <span key={e.name}>
                  {i > 0 && ", "}
                  <a href={e.url} target="_blank" rel="noreferrer" className="text-info hover:underline">
                    {e.name} ↗
                  </a>
                </span>
              ))}{" "}
              and paste the product link here.
            </p>
          )}
        </Section>
      )}
    </>
  );
  // The popup's arrow: closes it, scrolls the item's card or row to the middle of the screen and
  // lights it until the next tap. An item not on this page (home's group boxes, another
  // category) opens its category page, which does the same (?added=).
  const jumpTo = (id: string, category: string | null) => {
    setSaved(null);
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-item="${CSS.escape(id)}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        haloItem(el);
        return onAdded?.(id);
      }
      if (category) return router.push(`/inventory/c/${encodeURIComponent(category)}?added=${encodeURIComponent(id)}`);
      openItem(id);
    });
  };
  // After adding: a borderless card floating near the bottom over a lightly blurred page; a tap
  // anywhere outside it closes it (Harel, 2026-11-03).
  useEffect(() => {
    if (!saved || draft) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); // the Esc is this popup's, not the side columns'
      setSaved(null);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [saved, draft]);
  const addedPopup =
    saved &&
    !draft &&
    createPortal(
      <>
        <div aria-hidden className="fixed inset-0 z-50 bg-black/20 backdrop-blur-[1.5px]" onClick={() => setSaved(null)} />
        <div
          role="dialog"
          aria-label="Item added"
          className="fixed inset-x-3 bottom-4 z-[51] mx-auto max-w-md space-y-2.5 rounded-2xl border border-emerald-500/50 bg-surface/95 p-3.5 text-sm text-emerald-800 shadow-2xl ring-1 ring-emerald-400/30 backdrop-blur-md dark:text-emerald-300"
          style={{ paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1">
              Added <span translate="no" className="font-semibold">{saved.name}</span>.{saved.message && ` ${saved.message}`}
            </span>
            {onAdded && (
              <button
                type="button"
                className="btn min-h-14 min-w-16 shrink-0 px-6 text-xl active:scale-[0.98]"
                title="Go to item"
                aria-label="Go to item"
                onClick={() => jumpTo(saved.id, saved.category)}
              >
                <Icon name="arrow" className="h-7 w-7" />
              </button>
            )}
            <button
              type="button"
              className="btn min-h-14 shrink-0 px-6 text-lg active:scale-[0.98]"
              onClick={() => {
                setSaved(null);
                openItem(saved.id);
              }}
            >
              Edit
            </button>
          </div>
          <button
            type="button"
            className="btn-primary min-h-11 w-full active:scale-[0.98]"
            onClick={() => {
              setSaved(null);
              start({ category: saved.draft.category, locationId: saved.draft.locationId, locationTouched: true });
            }}
          >
            + Add a different item
          </button>
        </div>
      </>,
      document.body,
    );
  const form = draft && (
    <ItemForm
      itemId={null}
      draft={draft}
      setDraft={setDraft}
      categories={categories}
      locations={locations}
      conditions={conditions}
      items={items}
      onCancel={() => setDraft(null)}
      onSubmit={(input) => add(input, draft, draft)}
      onSaved={() => setDraft(null)}
    />
  );
  // Holding a result shows its whole name and picture until the finger lifts (Harel, 2026-11-12).
  const peek = usePeek();
  const panel = "hold-area space-y-3 overflow-y-auto rounded-2xl border border-line-strong bg-surface p-3 shadow-[0_16px_40px_-12px_rgba(17,19,24,0.35)]";
  return (
    <div className="relative min-w-0 flex-1 sm:max-w-2xl">
      <label ref={label} className="relative block">
        <Icon name={edit ? "box" : "search"} className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-subtle" />
        <input
          ref={box}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setReadError(null);
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            // A pasted link is read; anything else is a search: Enter keeps the filter and
            // closes the results (Harel, 2026-10-28). "+ Create" in the results adds it.
            if (edit && link) return readLink();
            setFocus(false);
            box.current?.blur();
          }}
          placeholder={onPick ? placeholder : edit ? "Find or add: type a name or paste a link" : placeholder}
          className="input min-h-12 py-3 pr-10 pl-11 text-base"
          aria-label={edit ? "Add or find an item" : "Search the inventory"}
        />
        {q && (
          <button type="button" onClick={() => setQ("")} className="press absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-subtle hover:text-fg" aria-label="Clear">
            <Icon name="close" className="h-4 w-4" />
          </button>
        )}
      </label>
      {!query && !draft && !saved && (edit || searchFor) && (
        <div className={`mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 ${lineOnPhone ? "" : "max-sm:hidden"}`}>
          {searchFor && (
            <button
              type="button"
              onClick={() => {
                setQ(searchFor);
                box.current?.focus();
              }}
              className="btn h-8 max-w-full gap-1.5 text-xs active:scale-[0.98]"
              title={`Search the inventory and stores for "${searchFor}"`}
            >
              <Icon name="search" className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Search “{searchFor.length > 32 ? `${searchFor.slice(0, 32)}…` : searchFor}”</span>
            </button>
          )}
          {edit && (
            <button type="button" onClick={() => start({ category: defaultCategory })} className="text-sm font-medium text-accent hover:underline">
              + Add without searching
            </button>
          )}
        </div>
      )}

      {open &&
        (floats
          ? float &&
            createPortal(
              <>
                {phone && float.style.top != null && (
                  // Tapping the dimmed page blurs the box, which closes the results.
                  <div aria-hidden style={{ top: float.style.top }} className="modal-backdrop fixed inset-x-0 bottom-0 z-[59]" />
                )}
                <div style={float.style} className={`fixed z-[60] ${panel}`} onMouseDown={(e) => e.preventDefault()} {...peek.hold}>
                  {results}
                  {peek.card}
                </div>
              </>,
              float.host,
            )
          : (
            <div className={`absolute top-full right-0 left-0 z-40 mt-1.5 max-h-[min(70dvh,32rem)] ${panel}`} onMouseDown={(e) => e.preventDefault()} {...peek.hold}>
              {results}
              {peek.card}
            </div>
          ))}

      {readError && <p className="mt-2 text-sm text-warn">{readError}</p>}
      {phone ? (
        // On phones the form is a sheet from the bottom, the whole width, its Add button always
        // in view.
        <Dialog open={!!draft} onClose={() => setDraft(null)} title="Add an item" sheet>
          {form}
        </Dialog>
      ) : (
        draft && <div className="panel mt-3 p-4">{form}</div>
      )}
      {addedPopup}
    </div>
  );
}

// The halo around an item the popup's arrow brought you to: set straight on the element so no
// re-render can lose it, and gone at the next tap or click anywhere.
export function haloItem(el: Element) {
  document.querySelectorAll("[data-halo]").forEach((x) => x.removeAttribute("data-halo"));
  el.setAttribute("data-halo", "on");
  const off = () => el.removeAttribute("data-halo");
  setTimeout(() => window.addEventListener("pointerdown", off, { once: true }), 300);
}

export const bestOffer = (g: ProductGroup) => g.offers.filter((o) => o.price != null).sort((a, b) => a.price! - b.price!)[0] ?? g.offers[0];

function Section({ title, children, bodyClassName = "" }: { title: string; children: React.ReactNode; bodyClassName?: string }) {
  return (
    <div>
      <div className="px-2 pb-1 text-[0.6875rem] font-semibold tracking-wide text-subtle uppercase">{title}</div>
      <div className={`space-y-0.5 ${bodyClassName}`}>{children}</div>
    </div>
  );
}

// `team`: the title is a shelf item's name, left as typed in Hebrew mode.
function Row({ onClick, icon, img, title, detail, team }: { onClick: () => void; icon: "box" | "download" | "spark"; img?: string | null; title: string; detail: string; team?: boolean }) {
  return (
    <button type="button" onClick={onClick} {...peekProps(title, img, detail)} className="press flex min-h-12 w-full min-w-0 items-center gap-3 rounded-xl px-2 py-1.5 text-left hover:bg-raised">
      <span className="thumb-well flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
        {img ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={img} alt="" className="h-full w-full object-contain p-0.5" />
        ) : (
          <Icon name={icon} className="h-5 w-5 text-accent" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span translate={team ? "no" : undefined} className="block truncate text-sm font-semibold text-fg">
          {title}
        </span>
        <span className="block truncate text-xs text-muted">{detail}</span>
      </span>
    </button>
  );
}
