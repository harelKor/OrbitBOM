"use client";

import { useEffect, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { callsText, type UpdateCost } from "@/lib/versions/updateCostMath";

// The confirm window before an Update (Harel, 2026-12-19): what it will spend in Onshape calls,
// worked out for free from what's stored (a range: only Onshape knows which Part Studios changed),
// and "See exact count", which asks Onshape for the first few things the update reads anyway (kept
// for it) and gives the exact number. Update runs it, Cancel spends nothing.
// `query`: the update-cost route's flow and owner ("flow=bom&system=<id>").
export function UpdateCostWindow({ open, onClose, onConfirm, title, query, confirmLabel = "Update" }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; query: string; confirmLabel?: string }) {
  const [cost, setCost] = useState<UpdateCost | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(open);
  const [counting, setCounting] = useState(false);
  // Each opening starts afresh.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCost(null);
      setError(null);
      setLoading(true);
    }
  }

  const read = async (exact: boolean) => {
    const res = await fetch(`/api/onshape/update-cost?${query}${exact ? "&exact=1" : ""}`, { cache: "no-store" }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as (UpdateCost & { error?: string }) | null;
    if (!res?.ok || !body || body.error) throw new Error(body?.error ?? "Couldn't work out the cost. The update still works.");
    return body;
  };

  useEffect(() => {
    if (!open) return;
    let live = true;
    read(false)
      .then((c) => live && setCost(c))
      .catch((err: Error) => live && setError(err.message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again each time it opens
  }, [open, query]);

  const countExactly = async () => {
    setCounting(true);
    setError(null);
    try {
      setCost(await read(true));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCounting(false);
    }
  };

  const short = cost && (cost.left.team < cost.high || cost.left.member < cost.high);
  return (
    <Dialog open={open} onClose={onClose} title={title} width="w-[min(30rem,calc(100vw-2rem))]">
      <div className="space-y-3 text-sm">
        {loading && <p className="animate-pulse text-muted">Working out the cost…</p>}
        {cost && (
          <>
            <div>
              <p className="text-2xl font-semibold tabular-nums">{callsText(cost)}</p>
              <p className="text-xs text-subtle">{cost.exact ? `Exact count from Onshape (it used ${cost.spent ?? 0}).` : "Estimate from what's stored: no Onshape calls used."}</p>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-fg-2">
              {cost.why.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
            {cost.then && <p className="text-xs text-muted">{cost.then}</p>}
            <p className={`rounded-md border px-3 py-2 tabular-nums ${short ? "border-rose-500/40 bg-rose-500/10 text-rose-600" : "border-line bg-raised text-muted"}`}>
              Left today: <span className="font-semibold">{cost.left.team}</span> for the team · <span className="font-semibold">{cost.left.member}</span> for you
            </p>
          </>
        )}
        {error && <p className="text-rose-600">{error}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {cost && !cost.exact && cost.exactCost && (
            <button type="button" className="btn mr-auto active:scale-[0.98] pointer-coarse:min-h-9" disabled={counting} onClick={() => void countExactly()}>
              {counting ? "Counting…" : `See exact count (${callsText(cost.exactCost)})`}
            </button>
          )}
          <button type="button" className="btn active:scale-[0.98] pointer-coarse:min-h-9" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-primary active:scale-[0.98] pointer-coarse:min-h-9"
            disabled={counting}
            onClick={() => {
              onClose();
              onConfirm();
            }}
          >
            {confirmLabel}
          </button>
        </div>
        {cost && !cost.exact && cost.exactCost && <p className="text-right text-xs text-subtle">The exact count reads what the update reads first; the update then reuses it.</p>}
      </div>
    </Dialog>
  );
}
