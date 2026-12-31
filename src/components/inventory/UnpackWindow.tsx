"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { updateCotsParts } from "@/app/(app)/cots/actions";
import { setItemLocation } from "@/app/(app)/inventory/actions";
import { ArrivedWindow } from "@/components/cots/ArrivedWindow";
import { Dialog } from "@/components/Dialog";
import { FindButton } from "@/components/map/FindButton";
import { Icon } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { spreadArrived } from "@/lib/cotsArrival";
import { matchesSearch } from "@/lib/inventory/searchWords";
import { afterArrival, waitingGroups, whoFor, type ArrivalGroup, type ArrivalLine } from "@/lib/inventory/unpack";
import { safeAction } from "@/lib/safeAction";
import { LocationPicker } from "./LocationPicker";
import { Scanner } from "./scan/Scanner";
import type { InvCategory, Item, Location } from "./types";

// Unpacking a delivery (Harel, 2026-12-31): scan the items one after another, or tap them in the list
// under the camera (the only way for one that isn't in the inventory yet). Each is one job however many
// systems it was ordered for: How many arrived? is asked once and shared out over its order lines
// (cotsArrival.ts), the rest stays for the next box, and then it says where to put it. Finish shows what
// came. Opened from Scan (ScanButton) and the Order List (`shelf` left out: it's loaded here).
type Shelf = { items: Item[]; categories: InvCategory[]; locations: Location[] };
type Marked = { key: string; title: string; who: string; came: number; of: number };
type Put = { title: string; came: number; itemId: string | null; placeId: string | null };
const NONE: Shelf = { items: [], categories: [], locations: [] };

async function readJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !body) throw new Error(body?.error ?? "Couldn't load the orders.");
  return body;
}

export function UnpackWindow({ shelf: given, onClose }: { shelf?: Shelf; onClose: () => void }) {
  const router = useRouter();
  const [loaded, setLoaded] = useState<Shelf | null>(null);
  const shelf = given ?? loaded;
  const { items, categories, locations } = shelf ?? NONE;
  const [lines, setLines] = useState<ArrivalLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marked, setMarked] = useState<Marked[]>([]);
  const [asking, setAsking] = useState<ArrivalGroup | null>(null);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false); // the same, for two scans in one moment
  const [put, setPut] = useState<Put | null>(null);
  const [summary, setSummary] = useState(false);

  const live = useRef(true);
  const load = useCallback(
    () =>
      readJson<{ lines: ArrivalLine[] }>("/api/inventory/arrivals")
        .then((r) => live.current && setLines(r.lines))
        .catch((e: Error) => live.current && setError(e.message === "Failed to fetch" ? "Couldn't load the orders. Check your connection." : e.message)),
    [],
  );
  const own = !!given;
  useEffect(() => {
    live.current = true;
    void load();
    if (!own)
      readJson<Shelf>("/api/inventory/shelf")
        .then((s) => live.current && setLoaded(s))
        .catch(() => live.current && setError("Couldn't load the orders. Check your connection."));
    return () => {
      live.current = false;
    };
  }, [load, own]);

  const groups = useMemo(() => waitingGroups(lines ?? []), [lines]);
  const ofItem = useMemo(() => new Map(groups.flatMap((g) => (g.itemId ? [[g.itemId, g] as const] : []))), [groups]);
  // What has no item yet can't be scanned, so it's on top.
  const listed = useMemo(() => [...groups].sort((a, b) => Number(!!a.itemId) - Number(!!b.itemId)), [groups]);

  const save = async (g: ArrivalGroup, came: number) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    const edits = spreadArrived(g.lines.map((l) => ({ id: l.partId, amount: l.amount })), came);
    const r = await safeAction(() => updateCotsParts(edits));
    busy.current = false;
    if (!live.current) return;
    setSaving(false);
    if (r.error) {
      toast(r.error, true);
      // Somebody else received some of it: what's left now.
      return void load();
    }
    setLines((all) => all && afterArrival(all, edits));
    setMarked((m) => {
      const before = m.find((x) => x.key === g.key);
      return before ? m.map((x) => (x === before ? { ...x, came: x.came + came } : x)) : [...m, { key: g.key, title: g.title, who: whoFor(g.lines), came, of: g.left }];
    });
    toast(r.message ?? (came < g.left ? `${came} of ${g.left} on the shelf, the rest stays In Route` : `${g.title}: on the shelf`));
    const item = items.find((i) => i.id === g.itemId);
    setPut(item ? { title: g.title, came, itemId: item.id, placeId: item.locationId } : null);
    if (item) return;
    // Its item was made just now, or isn't on this list (a sheet).
    const made = await readJson<{ item: { itemId: string; locationId: string | null } | null }>(`/api/inventory/arrivals?part=${edits[0].id}`).catch(() => null);
    if (live.current && made?.item) setPut({ title: g.title, came, itemId: made.item.itemId, placeId: made.item.locationId });
  };
  const arrive = (g: ArrivalGroup | undefined) => {
    if (!g || busy.current || asking) return;
    if (g.left > 1) setAsking(g);
    else void save(g, 1);
  };
  const place = async (itemId: string, id: string | null) => {
    setPut((p) => p && { ...p, placeId: id });
    const r = await safeAction(() => setItemLocation(itemId, id));
    if (r.error) {
      toast(r.error, true);
      setPut((p) => (p?.itemId === itemId ? { ...p, placeId: null } : p));
    }
  };
  const finish = () => {
    setSummary(true);
    if (marked.length) router.refresh();
  };
  const close = () => {
    onClose();
    if (marked.length) router.refresh();
  };
  const finished = marked.filter((m) => !groups.some((g) => g.key === m.key)).length;

  return (
    <>
      <Dialog open onClose={close} title={summary ? "Unpacked" : "Unpack"}>
        {summary ? (
          <div className="space-y-3">
            {marked.length === 0 ? (
              <p className="text-sm text-muted">Nothing was unpacked.</p>
            ) : (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {marked.map((m) => (
                  <li key={m.key} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span dir="auto" translate="no" className="block truncate font-medium">{m.title}</span>
                      <span dir="auto" translate="no" className="block truncate text-xs text-subtle">{m.who}</span>
                    </span>
                    <span className={`shrink-0 font-mono font-bold tabular-nums ${m.came < m.of ? "text-warn" : "text-ok"}`}>{`${m.came} / ${m.of}`}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-muted">{`${marked.length} unpacked · ${groups.length} still on their way`}</p>
            <button type="button" className="btn-primary min-h-12 w-full justify-center active:scale-[0.98]" onClick={close}>
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {error ? (
              <Notice tone="error">{error}</Notice>
            ) : (
              <div className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 text-muted tabular-nums">{!lines ? "Loading the orders…" : groups.length + finished === 0 ? "Nothing is on its way." : `${finished} of ${groups.length + finished} unpacked`}</span>
                <button type="button" className="btn-primary min-h-11 shrink-0 active:scale-[0.98]" onClick={finish}>
                  Finish
                </button>
              </div>
            )}
            {put?.itemId && <PutHere put={put} locations={locations} onPlace={(id) => void place(put.itemId!, id)} onClose={() => setPut(null)} />}
            <Scanner
              canAdd={false}
              waiting={!lines || !shelf}
              hold={saving || !!asking}
              items={items}
              categories={categories}
              locations={locations}
              pick={{
                countOf: (id) => (marked.some((m) => m.key === id) ? 1 : 0),
                maxOf: (item) => (ofItem.has(item.id) ? 1 : 0),
                onStep: () => {},
                one: {
                  of: (item) => {
                    if (!lines) return null;
                    const g = ofItem.get(item.id);
                    if (g) return { label: g.left > 1 ? `Arrived (${g.left})` : "Arrived" };
                    return marked.some((m) => m.key === item.id) ? { label: "Unpacked", done: true } : { label: "Not on order", disabled: true };
                  },
                  run: (item) => arrive(ofItem.get(item.id)),
                  first: { has: (item) => ofItem.has(item.id), rest: "Not on order" },
                  place: true,
                },
              }}
              onCode={(code) => {
                // A product's own barcode: the item whose name or specs hold it.
                const hits = items.filter((i) => ofItem.has(i.id) && matchesSearch([i.name, ...Object.values(i.specs)].join(" "), code));
                if (hits.length === 1) arrive(ofItem.get(hits[0].id));
                else toast(hits.length ? "That code fits several items: scan the part itself." : "Nothing on its way has this code.", true);
              }}
              onPart={() => toast("That's a made part, not an order.", true)}
              onNew={() => {}}
              onClose={finish}
            />
            {listed.length > 0 && (
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-fg">Also on the way</h3>
                <ul className="max-h-[40dvh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line">
                  {listed.map((g) => (
                    <Waiting key={g.key} group={g} disabled={saving} onArrived={() => arrive(g)} />
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </Dialog>
      {asking && <ArrivedWindow title={asking.title} total={asking.left} onSave={(came) => void save(asking, came)} onClose={() => setAsking(null)} />}
    </>
  );
}

// One item still on its way, received by a tap.
function Waiting({ group: g, disabled, onArrived }: { group: ArrivalGroup; disabled: boolean; onArrived: () => void }) {
  const who = whoFor(g.lines);
  return (
    <li className="flex items-center gap-2.5 px-2.5 py-2">
      <span className="thumb-well flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md">
        {g.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={g.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />
        ) : (
          <Icon name="box" className="h-5 w-5 text-subtle" />
        )}
      </span>
      <span className="min-w-0 flex-1 text-sm">
        <span dir="auto" translate="no" className="line-clamp-2 leading-snug font-semibold break-words text-fg">{g.title}</span>
        {who && <span dir="auto" translate="no" className="block truncate text-xs text-subtle">{who}</span>}
        {g.lines.every((l) => l.removed) && <span className="block text-xs font-semibold text-warn">Removed from CAD</span>}
      </span>
      <button type="button" className="btn min-h-11 shrink-0 px-3 tabular-nums active:scale-[0.98]" disabled={disabled} onClick={onArrived}>
        {g.left > 1 ? `Arrived (${g.left})` : "Arrived"}
      </button>
    </li>
  );
}

// Where what just came goes: its drawer's picture, or a place to pick when it has none.
function PutHere({ put, locations, onPlace, onClose }: { put: Put; locations: Location[]; onPlace: (id: string | null) => void; onClose: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-ok/50 bg-ok/10 p-2.5">
      <span className="min-w-0 flex-1 text-sm">
        <span className="block text-xs font-semibold text-ok">{put.placeId ? "Put it here" : "It has no place yet"}</span>
        <span dir="auto" translate="no" className="line-clamp-2 leading-snug font-semibold break-words text-fg">{`${put.came} × ${put.title}`}</span>
      </span>
      {put.placeId ? (
        <FindButton picture places={locations} placeId={put.placeId} title="Where to put it" className="btn h-11 w-11 shrink-0 justify-center p-0 active:scale-[0.98]" />
      ) : (
        <LocationPicker locations={locations} value={null} onChange={onPlace} className="btn min-h-11 shrink-0 active:scale-[0.98]">
          Pick a place
        </LocationPicker>
      )}
      <button type="button" className="press flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-subtle hover:text-fg active:scale-[0.98]" aria-label="Close" onClick={onClose}>
        <Icon name="close" className="h-4 w-4" />
      </button>
    </div>
  );
}
