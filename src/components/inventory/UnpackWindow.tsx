"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { updateCotsParts } from "@/app/(app)/cots/actions";
import type { ArrivalLine } from "@/app/api/inventory/arrivals/route";
import { ArrivedWindow } from "@/components/cots/ArrivedWindow";
import { Dialog } from "@/components/Dialog";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { spreadArrived } from "@/lib/cotsArrival";
import { matchesSearch } from "@/lib/inventory/searchWords";
import { safeAction } from "@/lib/safeAction";
import { Scanner } from "./scan/Scanner";
import type { InvCategory, Item, Location } from "./types";

// Unpacking a delivery (Harel, 2026-12-31): scan the items one after another; each scan sets its In Route
// order line In Stock (the oldest delivery first), asking How many arrived? when the line is for more than
// one (cotsArrival.ts). Finish shows what came. Opened from the Scan window's Unpack (ScanButton).
type Marked = { line: ArrivalLine; came: number; item: string };

export function UnpackWindow({ items, categories, locations, onClose }: { items: Item[]; categories: InvCategory[]; locations: Location[]; onClose: () => void }) {
  const router = useRouter();
  const [lines, setLines] = useState<ArrivalLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marked, setMarked] = useState<Marked[]>([]);
  const [asking, setAsking] = useState<{ line: ArrivalLine; item: Item } | null>(null);
  const [summary, setSummary] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/inventory/arrivals", { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { lines: ArrivalLine[] }).lines : Promise.reject(new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't load the orders."))))
      .then((l) => live && setLines(l))
      .catch((e: Error) => live && setError(e.message === "Failed to fetch" ? "Couldn't load the orders. Check your connection." : e.message));
    return () => {
      live = false;
    };
  }, []);
  const done = new Set(marked.map((m) => m.line.partId));
  const waiting = (item: Item) => (lines ?? []).filter((l) => l.itemId === item.id && !done.has(l.partId));
  const save = async (line: ArrivalLine, item: Item, came: number) => {
    const r = await safeAction(() => updateCotsParts(spreadArrived([{ id: line.partId, amount: line.amount }], came)));
    if (r.error) return toast(r.error, true);
    setMarked((m) => [...m, { line, came, item: item.name }]);
    toast(came < line.amount ? `${came} of ${line.amount} on the shelf, the rest stays In Route` : `${item.name}: on the shelf`);
  };
  const arrive = (item: Item) => {
    const line = waiting(item)[0];
    if (!line) return;
    if (line.amount > 1) setAsking({ line, item });
    else void save(line, item, 1);
  };
  const finish = () => {
    setSummary(true);
    if (marked.length) router.refresh();
  };
  const close = () => {
    onClose();
    if (marked.length) router.refresh();
  };
  const total = lines?.length ?? 0;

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
                  <li key={m.line.partId} className="flex items-center gap-2 px-3 py-2 text-sm">
                    <span className="min-w-0 flex-1">
                      <span dir="auto" translate="no" className="block truncate font-medium">{m.item}</span>
                      <span translate="no" className="block truncate text-xs text-subtle">{[m.line.robot, m.line.system].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className={`shrink-0 font-mono font-bold tabular-nums ${m.came < m.line.amount ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}`}>{`${m.came} / ${m.line.amount}`}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-sm text-muted">{`${marked.length} unpacked · ${Math.max(total - marked.length, 0)} still on their way`}</p>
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
                <span className="min-w-0 flex-1 text-muted">{!lines ? "Loading the orders…" : total === 0 ? "Nothing is on its way." : `${marked.length} of ${total} unpacked`}</span>
                <button type="button" className="btn-primary min-h-11 shrink-0 active:scale-[0.98]" onClick={finish}>
                  Finish
                </button>
              </div>
            )}
            <Scanner
              canAdd={false}
              waiting={!lines}
              items={items}
              categories={categories}
              locations={locations}
              pick={{
                countOf: (id) => marked.filter((m) => m.line.itemId === id).length,
                maxOf: (item) => (lines ?? []).filter((l) => l.itemId === item.id).length,
                onStep: () => {},
                one: {
                  of: (item) => {
                    if (!lines) return null;
                    const left = waiting(item);
                    if (left.length) return { label: left[0].amount > 1 ? `Arrived (${left[0].amount})` : "Arrived" };
                    return done.size && marked.some((m) => m.line.itemId === item.id) ? { label: "Unpacked", done: true } : { label: "Not on order", disabled: true };
                  },
                  run: arrive,
                },
              }}
              onCode={(code) => {
                // A product's own barcode: the item whose name or specs hold it.
                const hits = items.filter((i) => waiting(i).length && matchesSearch([i.name, ...Object.values(i.specs)].join(" "), code));
                if (hits.length === 1) arrive(hits[0]);
                else toast(hits.length ? "That code fits several items: scan the part itself." : "Nothing on its way has this code.", true);
              }}
              onPart={() => toast("That's a made part, not an order.", true)}
              onNew={() => {}}
              onClose={finish}
            />
          </div>
        )}
      </Dialog>
      {asking && <ArrivedWindow title={asking.item.name} total={asking.line.amount} onSave={(came) => void save(asking.line, asking.item, came)} onClose={() => setAsking(null)} />}
    </>
  );
}
