"use client";

import { Suspense, createContext, lazy, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OPEN_PART_EVENT, OPEN_PART_PENDING, type OpenPartDetail } from "@/components/dashboard/modelEvents";
import { updatePart, type loadPartWindow } from "@/app/(app)/parts-actions";
import { read } from "@/lib/reads";
import { BomProvider, useBom } from "./BomContext";
import type { SaveFn } from "./fields";
import { partIds, partTitle, type CardPart } from "./types";
import { Dialog } from "@/components/Dialog";
import { remember } from "@/components/shell/lately";
import { useBackCloses } from "@/components/ui/useBackCloses";
import { warmUp } from "@/components/ui/warmUp";
import { toast } from "@/components/ui/Toaster";

// The window's body (with the drawing editor and three.js under it) loads the first time a part
// window opens, not with every page (audit 2026-11-25 X-5); a page with part cards warms it in idle
// time, so the first open rarely waits and every later one is instant.
const loadDetails = () => import("./PartDetails");
const PartDetails = lazy(() => loadDetails().then((m) => ({ default: m.PartDetails })));

type Bom = ReturnType<typeof useBom>;
type Open = { part: CardPart; save: SaveFn; bom: Bom };

// Fired on window to open a part's window from a page that has no card for it (an inventory
// item's Needed by): the provider loads the part and opens it on top of the page. `done` says
// whether it opened.
const OPEN_PART_LOAD_EVENT = "orbit:open-part-load";
type OpenPartLoadDetail = { partId: string; done: (ok: boolean) => void };
// The part to open after reloading a page that was older than the deploy; "tried:<id>" once it
// was opened from there, so a second failure doesn't reload again.
const RELOAD_OPEN_KEY = "orbit:open-part-after-reload";

// Opens a part's details window where you are: a card for it on this page opens it (with that
// page's save), else the part is loaded.
export function openPartWindow(partId: string): Promise<boolean> {
  const here: OpenPartDetail = { partId, taken: false };
  window.dispatchEvent(new CustomEvent(OPEN_PART_EVENT, { detail: here }));
  if (here.taken) return Promise.resolve(true);
  return new Promise((done) => window.dispatchEvent(new CustomEvent<OpenPartLoadDetail>(OPEN_PART_LOAD_EVENT, { detail: { partId, done } })));
}

// The parts whose windows are open now, kept outside React so a card asks only about its own part:
// as a context value, opening or closing one window redrew every card on the page.
let openIds: ReadonlySet<string> = new Set();
// The part window on top, for Follow (Harel, 2026-12-31).
let topId: string | null = null;
export const topPartWindow = () => topId;
// Closes every part window (a followed member closed theirs).
export const CLOSE_PART_WINDOWS_EVENT = "orbit:close-part-windows";
const openListeners = new Set<() => void>();
const subscribeOpen = (l: () => void) => {
  openListeners.add(l);
  return () => void openListeners.delete(l);
};

export const useTopPartWindow = () => useSyncExternalStore(subscribeOpen, topPartWindow, () => null);

const Ctx = createContext<{ open: (o: Open) => void; sync: (o: Open) => void }>({ open: () => {}, sync: () => {} });

// The part details window lives here, once for the whole app, and not inside the card that opened
// it: an edit that moves the card (a new status puts it in another column or section) re-creates
// the card, and the window would close mid-edit. The open card keeps the window's part current.
// Windows stack: a part opened from inside another part's window (a fit note on its drawing)
// opens on top, and closing it returns to the window and drawing below (Harel, 2026-11-01).
export function PartDetailsProvider({ children }: { children: React.ReactNode }) {
  const [stack, setStack] = useState<Open[]>([]);
  // Each part's latest save, read when the window saves, so a new save doesn't re-render it.
  const saves = useRef(new Map<string, SaveFn>());
  const open = useCallback((o: Open) => {
    saves.current.set(o.part.id, o.save);
    remember({ kind: "part", id: o.part.id, name: partTitle(o.part) });
    setStack((s) => {
      // The same part on top: show it as given. Another part opens above what's open.
      if (s.at(-1)?.part.id === o.part.id) return [...s.slice(0, -1), o];
      return [...s, o];
    });
  }, []);
  const sync = useCallback((o: Open) => {
    saves.current.set(o.part.id, o.save);
    setStack((s) => {
      let changed = false;
      const next = s.map((c) => {
        if (c.part.id !== o.part.id || (c.part === o.part && c.bom === o.bom)) return c;
        changed = true;
        return o;
      });
      return changed ? next : s;
    });
  }, []);
  // A part loaded on its own: an edit saves it and loads it again, so the window shows the change.
  useEffect(() => {
    const onLoad = async (e: Event) => {
      const { partId, done } = (e as CustomEvent<OpenPartLoadDetail>).detail;
      let first: Awaited<ReturnType<typeof loadPartWindow>>;
      try {
        first = await read("loadPartWindow", partId);
      } catch {
        // A page loaded before the last deploy calls this read by a name the new build doesn't
        // have ("Failed to find Server Action"), and the window never opened (Harel, 2026-11-07).
        // Reload once to get the new build; the part opens when the page is back.
        try {
          if (sessionStorage.getItem(RELOAD_OPEN_KEY) !== `tried:${partId}`) {
            sessionStorage.setItem(RELOAD_OPEN_KEY, partId);
            location.reload();
            return;
          }
          sessionStorage.removeItem(RELOAD_OPEN_KEY);
        } catch {}
        first = null;
      }
      if (!first) return done(false);
      const bom: Bom = { inventory: [], isAdmin: first.isAdmin, robotId: first.robotId ?? undefined };
      const save: SaveFn = async (changes) => {
        const r: { error?: string; message?: string } = await updatePart(partId, changes).catch(() => ({ error: "Couldn't save. Try again." }));
        if (r.error) toast(r.error, true);
        else if (r.message) toast(r.message);
        const next = await read("loadPartWindow", partId).catch(() => null);
        if (next) sync({ part: next.part, save, bom });
      };
      open({ part: first.part, save, bom });
      try {
        if (sessionStorage.getItem(RELOAD_OPEN_KEY) === `tried:${partId}`) sessionStorage.removeItem(RELOAD_OPEN_KEY);
      } catch {}
      done(true);
    };
    window.addEventListener(OPEN_PART_LOAD_EVENT, onLoad);
    // Back from that reload: open the part (once; a second failure doesn't reload again).
    let waiting: string | null = null;
    try {
      waiting = sessionStorage.getItem(RELOAD_OPEN_KEY);
    } catch {}
    if (waiting && !waiting.startsWith("tried:")) {
      sessionStorage.setItem(RELOAD_OPEN_KEY, `tried:${waiting}`);
      window.dispatchEvent(new CustomEvent<OpenPartLoadDetail>(OPEN_PART_LOAD_EVENT, { detail: { partId: waiting, done: () => {} } }));
    }
    return () => window.removeEventListener(OPEN_PART_LOAD_EVENT, onLoad);
  }, [open, sync]);
  const key = stack.map((o) => o.part.id).join(" ");
  useLayoutEffect(() => {
    openIds = new Set(key ? key.split(" ") : []);
    topId = key ? key.slice(key.lastIndexOf(" ") + 1) : null;
    openListeners.forEach((l) => l());
  }, [key]);
  useEffect(() => {
    const closeAll = () => setStack([]);
    window.addEventListener(CLOSE_PART_WINDOWS_EVENT, closeAll);
    return () => window.removeEventListener(CLOSE_PART_WINDOWS_EVENT, closeAll);
  }, []);
  const value = useMemo(() => ({ open, sync }), [open, sync]);
  return (
    <Ctx.Provider value={value}>
      {children}
      {stack.map((o, i) => (
        // Keyed by place and part: the windows below stay mounted (with any drawing open in them)
        // while one above is open.
        <BomProvider key={`${i}:${o.part.id}`} value={o.bom}>
          <StackedWindow part={o.part} saves={saves} onClose={() => setStack((s) => s.slice(0, i))} />
        </BomProvider>
      ))}
    </Ctx.Provider>
  );
}

function StackedWindow({ part, saves, onClose }: { part: CardPart; saves: React.RefObject<Map<string, SaveFn>>; onClose: () => void }) {
  const id = part.id;
  const save: SaveFn = (changes) => saves.current.get(id)?.(changes);
  // Back closes the window, as it does an item's; the page stays where it was.
  const box = useRef<HTMLDivElement>(null);
  useBackCloses(true, onClose, () => box.current?.querySelector("dialog") ?? null);
  return (
    <div ref={box} className="contents">
    <Suspense
      fallback={
        <Dialog open onClose={onClose} title={<span translate="no">{partTitle(part)}</span>} compact width="w-[min(74rem,calc(100vw-2rem))]">
          <p className="py-8 text-center text-sm text-muted">Loading…</p>
        </Dialog>
      }
    >
      <PartDetails part={part} save={save} onClose={onClose} />
    </Suspense>
    </div>
  );
}

// A card's way to open its part's window; while it's open the card hands it every new version of
// the part (and its save, which is bound to the page the card is on). A double-click on the part
// in a 3D view opens it too (OPEN_PART_EVENT), also right after the viewer brought us to its page.
export function usePartDetails(part: CardPart, save: SaveFn) {
  const { open, sync } = useContext(Ctx);
  const bom = useBom();
  const isOpen = useSyncExternalStore(subscribeOpen, () => openIds.has(part.id), () => false);
  useEffect(() => warmUp(loadDetails), []);
  const show = useRef(() => open({ part, save, bom }));
  useEffect(() => {
    show.current = () => open({ part, save, bom });
    if (isOpen) sync({ part, save, bom });
  });
  const ids = partIds(part);
  useEffect(() => {
    const mine = ids.split(" ");
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenPartDetail>).detail;
      if (detail.taken || !mine.includes(detail.partId)) return;
      detail.taken = true;
      show.current();
    };
    window.addEventListener(OPEN_PART_EVENT, onOpen);
    try {
      const pending = sessionStorage.getItem(OPEN_PART_PENDING);
      if (pending && mine.includes(pending)) {
        sessionStorage.removeItem(OPEN_PART_PENDING);
        show.current();
      }
    } catch {}
    return () => window.removeEventListener(OPEN_PART_EVENT, onOpen);
  }, [ids]);
  return () => open({ part, save, bom });
}
