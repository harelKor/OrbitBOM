"use client";

import { Suspense, createContext, lazy, useContext, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { warmUp } from "@/components/ui/warmUp";
import { adjustStock, countStock, itemPopup, type materialPopup } from "@/app/(app)/inventory/actions";
import { read } from "@/lib/reads";
import { safeAction } from "@/lib/safeAction";
import { Dialog } from "@/components/Dialog";
import { remember } from "@/components/shell/lately";
import { GoToButton } from "@/components/ui/GoToButton";
import { Notice } from "@/components/ui/Notice";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { orderHref } from "@/lib/inventory/season";
import type { PartChanges } from "@/lib/parts/changes";
import type { CotsOrderInfo } from "./CotsOrderBox";
import { variantConds } from "@/lib/inventory/variants";
import { elsewhere, heldUnits } from "@/lib/inventory/counting";
import { countItem, stepItem } from "@/lib/inventory/variantStock";
import { ProductName } from "@/components/ui/ProductName";
import type { CountTold } from "./CountQuestion";
import type { Item } from "./types";
import { printStickers } from "@/components/stickers/StickerHost";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";

// Anything connected to the inventory (a part card's material or inventory pill, a robot's
// inventory, an item card) opens this closable window instead of leaving the page (Harel,
// 2026-10-23). An item opens at once from what the page already has; the lists its pills need load
// behind it, and its history only when History is opened. The address gets ?item=<id>, so Back
// closes it and the link can be shared. − / + and the typed count show at once and save behind.

type ItemData = NonNullable<Awaited<ReturnType<typeof itemPopup>>>;
type MaterialData = Awaited<ReturnType<typeof materialPopup>>;
// A COTS card opens its item with the card's order: the window shows Need to Order and the
// order status, and saves through the card (so the COTS page updates with it).
export type CotsOrderContext = { info: CotsOrderInfo; save: (changes: PartChanges) => void };
type State =
  | { kind: "item"; id: string; preview: Item | null; data: ItemData | null; order: CotsOrderContext | null; missing?: boolean; edit?: boolean }
  | { kind: "material"; name: string; data: MaterialData | null }
  | null;

const Ctx = createContext<{ openItem: (id: string, preview?: Item, opts?: { cotsOrder?: CotsOrderContext; edit?: boolean }) => void; openMaterial: (name: string) => void }>({
  openItem: () => {},
  openMaterial: () => {},
});
export function useInventoryPopup() {
  useEffect(() => warmUp(loadWindow), []);
  return useContext(Ctx);
}

// The window's contents load the first time it opens (audit 2026-11-25 X-5: with the item form,
// devices panel, location picker and shop map they were in every page's JS), and are warmed in idle
// time once a page that can open the window is up, so even the first open rarely waits.
const loadWindow = () => import("./InventoryWindow");
const ItemBody = lazy(() => loadWindow().then((m) => ({ default: m.ItemBody })));
const MaterialBody = lazy(() => loadWindow().then((m) => ({ default: m.MaterialBody })));
const LOADING = <p className="py-8 text-center text-sm text-muted">Loading…</p>;

const ITEM_PARAM = "item";
const urlItem = () => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get(ITEM_PARAM));
function setUrlItem(id: string | null, push: boolean) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set(ITEM_PARAM, id);
  else url.searchParams.delete(ITEM_PARAM);
  // Plain history calls: Next picks the change up, so a refresh keeps ?item in the address.
  window.history[push ? "pushState" : "replaceState"](null, "", url);
}

export function InventoryPopupProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>(null);
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useHelpTopic("item", state?.kind === "item");
  const canWork = useCan("work");

  // Changes made in the window while its item loads. Saves wait behind the load (the browser runs
  // server actions one at a time), so the loaded item doesn't have them yet: they're applied to
  // it on arrival, or a + tapped right after opening would flash and vanish.
  const sinceLoad = useRef<{ id: string; changes: ((i: Item) => Partial<Item>)[] } | null>(null);
  const loadItem = (id: string) => {
    sinceLoad.current = { id, changes: [] };
    startTransition(async () => {
      let data: Awaited<ReturnType<typeof itemPopup>>;
      try {
        data = await itemPopup(id);
      } catch {
        setError("Couldn't load this item. Check the connection and try again.");
        return;
      }
      const late: ((i: Item) => Partial<Item>)[] = sinceLoad.current?.id === id ? sinceLoad.current.changes : [];
      sinceLoad.current = null;
      if (data) remember({ kind: "item", id, name: data.item.name });
      setState((s) => {
        if (s?.kind !== "item" || s.id !== id) return s;
        // A deleted item (or a wrong ?item= link) says so instead of loading forever.
        if (!data) return { ...s, missing: true };
        let item = data.item;
        for (const change of late) item = { ...item, ...change(item) } as typeof item;
        return { ...s, missing: false, data: { ...data, item } };
      });
    });
  };
  const loadMaterial = (name: string) =>
    startTransition(async () => {
      const data = await read("materialPopup", name);
      setState((s) => (s?.kind === "material" && s.name === name ? { ...s, data } : s));
    });
  const showItem = (id: string, preview: Item | null, order: CotsOrderContext | null = null, edit = false) => {
    setError(null);
    setState({ kind: "item", id, preview, data: null, order, edit });
    loadItem(id);
  };
  // `edit` opens straight on the item's form (Inventory's long-press Edit).
  const openItem = (id: string, preview?: Item, opts?: { cotsOrder?: CotsOrderContext; edit?: boolean }) => {
    showItem(id, preview ?? null, opts?.cotsOrder ?? null, opts?.edit);
    if (urlItem() !== id) setUrlItem(id, true);
  };
  const openMaterial = (name: string) => {
    setError(null);
    setState({ kind: "material", name, data: null });
    loadMaterial(name);
  };
  const close = () => {
    setState(null);
    if (urlItem()) setUrlItem(null, false);
  };

  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    shown.current = state?.kind === "item" ? state.id : null;
  });

  // One object for good, whose functions run the newest ones: every item card reads it, and a new one
  // at each change in the window redrew them all.
  const latest = useRef({ openItem, openMaterial });
  useLayoutEffect(() => {
    latest.current = { openItem, openMaterial };
  });
  const [ctx] = useState(() => ({
    openItem: (...args: Parameters<typeof openItem>) => latest.current.openItem(...args),
    openMaterial: (name: string) => latest.current.openMaterial(name),
  }));

  // A shared link opens its item; Back and Forward open or close the window.
  useEffect(() => {
    const sync = () => {
      const id = urlItem();
      // Back from a part's window opened over the item: it's on screen already.
      if (id && shown.current === id) return;
      if (id) showItem(id, null);
      else setState((s) => (s?.kind === "item" ? null : s));
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, []);

  // Every control in the window shows its change at once (outside the transition, so React
  // paints it before the save answers) and saves behind it; only a failed save reloads.
  const patchItem = (itemId: string, change: (i: Item) => Partial<Item>) => {
    if (sinceLoad.current?.id === itemId) sinceLoad.current.changes.push(change);
    setState((s) => {
      const patch = <T extends Item>(i: T): T => (i.id === itemId ? { ...i, ...change(i) } : i);
      if (s?.kind === "material") return { ...s, data: s.data && { ...s.data, items: s.data.items.map(patch) } };
      if (s?.kind !== "item" || s.id !== itemId) return s;
      return { ...s, preview: s.preview && patch(s.preview), data: s.data && { ...s.data, item: patch(s.data.item) } };
    });
  };
  const reload = () => {
    if (state?.kind === "item") loadItem(state.id);
    else if (state?.kind === "material") loadMaterial(state.name);
  };
  const after = (r: { error?: string }) => {
    if (r.error) setError(r.error);
    reload();
  };
  // Patch now, save in the background.
  const saveNow = (itemId: string, change: (i: Item) => Partial<Item>, run: () => Promise<{ error?: string }>) => {
    setError(null);
    patchItem(itemId, change);
    startTransition(async () => {
      // A failed save or an offline tap shows "Not saved" and reloads, dropping the patch.
      const r = await safeAction(run);
      if (r.error) after(r);
    });
  };
  const uncounted = variantConds(state?.kind === "item" ? (state.data?.conditions ?? []) : []);
  const step = (itemId: string, delta: number, size?: string) => saveNow(itemId, (i) => stepItem(i, delta, size, undefined, uncounted), () => adjustStock(itemId, delta, size));
  const count = (itemId: string, amount: number, told: CountTold) => saveNow(itemId, (i) => countItem(i, amount + elsewhere(heldUnits(i), told.answer), uncounted), () => countStock(itemId, amount, told));

  const item = state?.kind === "item" ? (state.data?.item ?? state.preview) : null;
  // Every item has a picture box (its photo or its category's drawing), so the title is the same for all.
  const name = state?.kind === "item" ? (item?.name ?? "Inventory item") : state?.kind === "material" ? state.name : "";
  // The arrow beside an item's name takes you to it on its category's page (Harel, 2026-11-04). It
  // only shuts the window: the new address has no ?item, and rewriting this one would cancel the move.
  const title =
    item?.category && state?.kind === "item" && !state.missing ? (
      <span className="flex min-w-0 items-center gap-2">
        <ProductName name={name} url={item.cotsLinks?.[0]?.url} />
        <GoToButton href={`/inventory/c/${encodeURIComponent(item.category)}?goto=${encodeURIComponent(item.id)}`} label="Go to this item in the inventory" onGo={() => setState(null)} />
      </span>
    ) : (
      name
    );
  return (
    <Ctx.Provider value={ctx}>
      {children}
      <Dialog open={!!state} onClose={close} title={title} width={state?.kind === "item" ? "w-[min(42rem,calc(100vw-2rem))]" : undefined} wide compact
        actions={
          // Its sticker with a QR code, at the end of the name line (Harel, 2026-12-24).
          state?.kind === "item" && !state.missing && item && canWork ? (
            <button type="button" className="btn h-8 w-8 justify-center p-0 active:scale-[0.98] pointer-coarse:h-10 pointer-coarse:w-10" onClick={() => printStickers({ kind: "item", ids: [state.id] })} aria-label="Print a sticker" title="Print a sticker with a QR code that opens this item">
              <Icon name="printer" className="h-4 w-4" />
            </button>
          ) : undefined
        }
      >
        {error && <Notice tone="error" className="mb-3">Couldn&apos;t save: {error}</Notice>}
        {state?.kind === "item" && state.missing && (
          <div className="py-6 text-center">
            <p className="text-sm text-muted">This item isn&apos;t in the inventory anymore. It was deleted, or the link is wrong.</p>
            <button type="button" className="btn mt-4 min-h-10 active:scale-[0.98]" onClick={close}>
              Close
            </button>
          </div>
        )}
        {state?.kind === "item" && !state.missing && !item && LOADING}
        {state?.kind === "item" && !state.missing && item && (
          <Suspense fallback={LOADING}>
          <ItemBody
            key={state.id}
            item={item}
            data={state.data}
            onStep={(d, b) => step(state.id, d, b)}
            onCount={(n, told) => count(state.id, n, told)}
            onSaved={() => after({})}
            onChange={(change, run) => saveNow(state.id, change, run)}
            onClose={close}
            // Only a window opened from the COTS page changes the order; anywhere else it's read-only.
            order={
              state.order ??
              (state.data?.order ? { info: { ...state.data.order, href: item.openOrder ? orderHref(item.openOrder) : undefined }, save: () => {} } : null)
            }
            orderEditable={!!state.order}
            startEdit={state.edit}
          />
          </Suspense>
        )}
        {state?.kind === "material" && !state.data && LOADING}
        {state?.kind === "material" && state.data && (
          <Suspense fallback={LOADING}>
            <MaterialBody data={state.data} onStep={step} onOpen={(id) => openItem(id, state.data?.items.find((i) => i.id === id))} onClose={close} />
          </Suspense>
        )}
      </Dialog>
    </Ctx.Provider>
  );
}
