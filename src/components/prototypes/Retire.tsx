"use client";

import { useState, useTransition } from "react";
import { bringBackAction, putBackAction, retirePrototypeAction } from "@/app/(app)/prototype-actions";
import { Dialog } from "@/components/Dialog";
import { usePermissions } from "@/components/shell/ModeContext";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import type { Stop } from "@/lib/prototypes/retirePlan";
import { safeAction } from "@/lib/safeAction";

// Retiring a prototype (Harel, 2026-12-31): it folds away, its open work stops, and its bought parts are
// ticked back to the shelf, now or later from its page. Bring back undoes all of it.

export type HeldPart = { id: string; name: string; n: number; thumbUrl: string | null };

const STOPS: [Stop, string][] = [
  ["make", "Stop being made"],
  ["qa", "Leave QA"],
  ["order", "Leave Orders"],
  ["way", "On their way: stay until they come"],
];

export function RetireButton({ systemId, stops, held }: { systemId: string; stops: Record<Stop, number>; held: HeldPart[] }) {
  const { canShape } = usePermissions();
  const [open, setOpen] = useState(false);
  if (!canShape) return null;
  return (
    <>
      <button type="button" className="btn pointer-coarse:min-h-11 active:scale-[0.98]" onClick={() => setOpen(true)}>
        Retire
      </button>
      {open && <RetireWindow systemId={systemId} stops={stops} held={held} onClose={() => setOpen(false)} />}
    </>
  );
}

function RetireWindow({ systemId, stops, held, onClose }: { systemId: string; stops: Record<Stop, number>; held: HeldPart[]; onClose: () => void }) {
  const [back, setBack] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const lines = STOPS.filter(([k]) => stops[k] > 0);
  const retire = () =>
    start(async () => {
      setError(null);
      const r = await safeAction(() => retirePrototypeAction(systemId, [...back]));
      if (r.error) setError(r.error);
      else onClose();
    });
  return (
    <Dialog open onClose={onClose} title="Retire this prototype?" sheet>
      <div className="space-y-4">
        <p className="text-sm text-muted">It folds away in the lists and its open work stops. Nothing is deleted, and Bring back undoes it.</p>
        {lines.length > 0 && (
          <ul className="divide-y divide-line rounded-lg border border-line text-sm">
            {lines.map(([k, label]) => (
              <li key={k} className="flex items-center gap-3 px-3 py-2">
                <span className="flex-1 text-fg-2">{label}</span>
                <span className="font-semibold tabular-nums">{stops[k]}</span>
              </li>
            ))}
          </ul>
        )}
        {held.length > 0 && <ShelfTicks held={held} back={back} onChange={setBack} />}
        {error && <Notice tone="error">{error}</Notice>}
        <button type="button" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={pending} onClick={retire}>
          {pending ? "Saving…" : "Retire"}
        </button>
      </div>
    </Dialog>
  );
}

// Its bought parts, ticked once they lie on the shelf again. Not ticked: still with the prototype.
function ShelfTicks({ held, back, onChange }: { held: HeldPart[]; back: ReadonlySet<string>; onChange: (next: ReadonlySet<string>) => void }) {
  const all = held.every((h) => back.has(h.id));
  return (
    <section aria-label="Back on the shelf?">
      <div className="mb-1 flex items-center gap-3">
        <h3 className="flex-1 font-semibold">Back on the shelf?</h3>
        <button type="button" className="btn min-h-9 pointer-coarse:min-h-11 active:scale-[0.98]" onClick={() => onChange(all ? new Set() : new Set(held.map((h) => h.id)))}>
          {all ? "None" : "All"}
        </button>
      </div>
      <p className="mb-2 text-sm text-muted">Tick what you put back. The rest stays with the prototype.</p>
      <ul className="divide-y divide-line rounded-lg border border-line">
        {held.map((h) => (
          <li key={h.id}>
            <label className="press flex min-h-12 cursor-pointer items-center gap-3 px-3 py-1.5">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-accent"
                checked={back.has(h.id)}
                onChange={(e) => {
                  const next = new Set(back);
                  if (e.target.checked) next.add(h.id);
                  else next.delete(h.id);
                  onChange(next);
                }}
              />
              <span className="thumb-well flex h-9 w-9 shrink-0 items-center justify-center rounded">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable */}
                {h.thumbUrl && <img src={h.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />}
              </span>
              <span translate="no" dir="auto" className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{h.name}</span>
              <span className="text-sm font-semibold tabular-nums">×{h.n}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

// On a retired prototype's page: who retired it, Bring back, and the bought parts it still holds.
export function RetiredNote({ systemId, at, by, held }: { systemId: string; at: string; by: string; held: HeldPart[] }) {
  const { canShape, canWork } = usePermissions();
  const [back, setBack] = useState<ReadonlySet<string>>(new Set());
  const [pending, start] = useTransition();
  const ticked = held.filter((h) => back.has(h.id)).map((h) => h.id);
  const putBack = () =>
    start(async () => {
      const r = await safeAction(() => putBackAction(systemId, ticked));
      if (r.error) return toast(r.error, true);
      setBack(new Set());
      toast("Back on the shelf.");
    });
  const bring = async () => {
    if (!(await askConfirm({ title: "Bring this prototype back?", body: "Its parts go back to the status they had, and its bought parts are taken off the shelf again while they are free.", confirm: "Bring back" }))) return;
    start(async () => {
      const r = await safeAction(() => bringBackAction(systemId));
      if (r.error) return toast(r.error, true);
      const n = r.gone?.length ?? 0;
      // More than a glance: these have to be taken or ordered again.
      if (n) await askConfirm({ alert: true, title: "Some bought parts are used elsewhere", body: <><p>They are Not Started now: take or order them again.</p><ul translate="no" className="mt-2 list-disc ps-5">{r.gone!.map((name, i) => <li key={i} dir="auto">{name}</li>)}</ul></> });
      else toast(r.kept ? "Brought back. What was edited since stays as it is." : "Brought back.");
    });
  };
  return (
    <section aria-label="Retired" className="panel space-y-4 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="font-semibold">Retired</h2>
          <p className="flex flex-wrap gap-x-2 text-sm text-muted">
            <LocalTime at={at} />
            <span translate="no">{by}</span>
          </p>
        </div>
        {canShape && (
          <button type="button" className="btn min-h-11 active:scale-[0.98]" disabled={pending} onClick={bring}>
            Bring back
          </button>
        )}
      </div>
      {canWork && held.length > 0 && (
        <>
          <ShelfTicks held={held} back={back} onChange={setBack} />
          <button type="button" className="btn-primary min-h-12 w-full justify-center active:scale-[0.98] sm:w-auto" disabled={pending || !ticked.length} onClick={putBack}>
            Put back on the shelf
          </button>
        </>
      )}
    </section>
  );
}
