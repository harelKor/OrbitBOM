"use client";

import { useEffect, useState, useTransition } from "react";
import { mergeParts, setPartDismissed } from "@/app/(app)/parts-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { Notice } from "@/components/ui/Notice";
import { StatusPill } from "@/components/ui/StatusPill";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { openPartWindow } from "./PartDetailsHost";
import { ownerPartId, partTitle, type CardPart } from "./types";

// Name collision (Harel, 2026-12-23): two different parts with one part number. The red tag opens a
// window with their cards, and Dismiss takes the one that isn't used out of the BOM
// (lib/parts/dismiss.ts): dimmed here and at the end of its system page, where Use again brings it back.
// Merge makes them one row, as Merge parts does (Harel, 2026-12-28).
export type CollisionPart = { id: string; systemId: string; name: string; thumbUrl: string | null; status: string; quantity: number; material: string | null; machine: string | null; onshape: string | null; dismissed: boolean };

const OPEN_EVENT = "orbit:name-collision";

export function CollisionTag({ part }: { part: Pick<CardPart, "id" | "memberIds"> }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: ownerPartId(part) }));
      }}
      className="hold-area press rounded-full bg-red-600 px-2.5 py-1 text-[0.6875rem] leading-none font-bold whitespace-nowrap text-white shadow-md hover:bg-red-500 active:scale-[0.98] pointer-coarse:py-2"
      title="Another part in this system has the same part number but a different shape. See them and pick the one in use."
    >
      Name collision
    </button>
  );
}

// The window, once for the whole app: dismissing a part takes its card (and its tag) off the page
// under it, and the window has to stay.
export function CollisionHost() {
  const [partId, setPartId] = useState<string | null>(null);
  const [parts, setParts] = useState<CollisionPart[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [out, setOut] = useState<Set<string>>(new Set()); // left out of the merge, when more than two
  const [merging, startMerge] = useTransition();
  const canDismiss = useCan("shape");
  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setPartId(id);
      setParts(null);
      setOut(new Set());
      setError(null);
      fetch(`/api/parts/${id}/collision`)
        .then(async (r) => {
          const body = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(body.error ?? "Couldn't load the parts.");
          setParts(body.parts);
        })
        .catch((err: Error) => setError(err.message));
    };
    window.addEventListener(OPEN_EVENT, on);
    return () => window.removeEventListener(OPEN_EVENT, on);
  }, []);
  const inUse = parts?.filter((p) => !p.dismissed) ?? [];
  const used = inUse.length;
  const toMerge = inUse.filter((p) => !out.has(p.id));
  const merge = () =>
    startMerge(async () => {
      const r = await safeAction(() => mergeParts(toMerge[0].systemId, toMerge[0].name, toMerge.map((p) => p.id)));
      if (r.error) return toast(r.error, true);
      if (r.message) toast(r.message);
      setPartId(null);
    });
  return (
    <Dialog open={!!partId} onClose={() => setPartId(null)} title="Name collision" wide>
      {partId && (
        <div className="space-y-3">
          <p className="text-sm text-muted">These parts have the same part number but different shapes. Dismiss the one that isn&apos;t used, merge them if they&apos;re really one part, or rename one in Onshape.</p>
          {error && <Notice tone="error">{error}</Notice>}
          {!parts && !error && <p className="text-sm text-subtle">Loading…</p>}
          {parts && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {parts.map((p) => (
                <CollisionCard
                  key={p.id}
                  part={p}
                  // One of them has to stay in use.
                  canDismiss={canDismiss && (p.dismissed || used > 1)}
                  picked={canDismiss && used > 2 && !p.dismissed ? !out.has(p.id) : undefined}
                  onPick={() => setOut((s) => (s.has(p.id) ? new Set([...s].filter((id) => id !== p.id)) : new Set([...s, p.id])))}
                  onChanged={(dismissed) => setParts((list) => list?.map((x) => (x.id === p.id ? { ...x, dismissed } : x)) ?? null)}
                />
              ))}
            </div>
          )}
          {canDismiss && used > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <p className="min-w-0 flex-1 text-sm text-muted">Merged parts show as one card with their amounts added up. Its Merged tag takes them apart again.</p>
              <button type="button" onClick={merge} disabled={merging || toMerge.length < 2} className="btn-primary min-h-9 active:scale-[0.98]">
                {merging ? "Merging…" : `Merge ${toMerge.length} parts`}
              </button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

// A system's dismissed parts, dimmed at the end of its page.
export function DismissedParts({ parts }: { parts: (Pick<CardPart, "id" | "systemId" | "displayName" | "onshapeName" | "thumbUrl" | "quantity" | "material" | "onshape"> & { status: string })[] }) {
  const can = useCan("shape");
  if (!parts.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="text-sm font-semibold text-subtle">Dismissed: not used</h2>
      <div className="card-grid">
        {parts.map((p) => (
          <CollisionCard key={p.id} part={{ ...p, name: partTitle(p), machine: null, onshape: p.onshape ?? null, dismissed: true }} canDismiss={can} />
        ))}
      </div>
    </section>
  );
}

function CollisionCard({ part, canDismiss, picked, onPick, onChanged }: { part: CollisionPart; canDismiss: boolean; picked?: boolean; onPick?: () => void; onChanged?: (dismissed: boolean) => void }) {
  const [pending, start] = useTransition();
  const toggle = () =>
    start(async () => {
      const r = await safeAction(() => setPartDismissed(part.id, !part.dismissed));
      if (r.error) return toast(r.error, true);
      onChanged?.(!part.dismissed);
    });
  const dim = part.dismissed ? "opacity-40 grayscale" : "";
  return (
    <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface-2">
      {!canDismiss && !part.dismissed && <span className="m-2 flex h-9 items-center justify-center text-sm font-semibold text-emerald-600 dark:text-emerald-400">In use</span>}
      {canDismiss && (
        <button type="button" onClick={toggle} disabled={pending} className={`btn m-2 h-9 justify-center active:scale-[0.98] ${part.dismissed ? "" : "text-rose-600 dark:text-rose-300"}`}>
          {pending ? "Saving…" : part.dismissed ? "Use again" : "Dismiss"}
        </button>
      )}
      <button type="button" onClick={() => void openPartWindow(part.id)} className={`min-w-0 text-left transition-opacity duration-150 ${dim}`}>
        <span className="thumb-well thumb-made flex aspect-[4/3] items-center justify-center">
          {part.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
            <img src={part.thumbUrl} alt="" className="h-full w-full object-contain p-3" />
          ) : (
            <span className="text-xs text-muted">No thumbnail yet</span>
          )}
        </span>
        <span className="block space-y-1.5 px-2.5 py-2">
          <span translate="no" dir="auto" className="block truncate text-[0.8125rem] font-semibold text-fg">{part.name}</span>
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <StatusPill status={part.status} />
            <span className="tabular-nums">×{part.quantity}</span>
          </span>
          {(part.material || part.machine) && <span className="block truncate text-xs text-muted">{[part.material, part.machine].filter(Boolean).join(" → ")}</span>}
        </span>
      </button>
      {picked !== undefined && (
        <label className="flex min-h-9 items-center gap-2 px-2.5 pb-1 text-xs font-medium text-fg-2">
          <input type="checkbox" checked={picked} onChange={onPick} className="h-4 w-4" />
          In the merge
        </label>
      )}
      {part.onshape && (
        <a href={part.onshape} target="_blank" rel="noreferrer" className={`px-2.5 pb-2 text-xs text-subtle hover:text-fg ${dim}`}>
          Open in Onshape ↗
        </a>
      )}
    </div>
  );
}
