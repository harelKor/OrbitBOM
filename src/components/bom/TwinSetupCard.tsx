"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { copyTwinSetupAction, dismissTwinSetupAction, undoTwinSetupAction, type TwinSetupResult } from "@/app/(app)/robots/actions";
import type { TwinOffer } from "@/lib/parts/twinSetup";
import { safeAction } from "@/lib/safeAction";

// The offer after a system's first sync (Harel, 2026-12-16): "Robot B's Intake has 84 of these 91
// parts unchanged. Copy their setup from Robot B?" Copy setup / Not now. After Not now, or once
// the parts were edited, a small "Copy setup from Robot B" button stays while there's something to
// copy. After a copy: what it did, with Undo.
export function TwinSetupCard({ systemId, offer }: { systemId: string; offer: TwinOffer }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState<(TwinSetupResult & { undone?: boolean }) | null>(null);
  const [later, setLater] = useState(false);

  const run = (action: () => Promise<TwinSetupResult>, after: (r: TwinSetupResult) => void) =>
    start(async () => {
      const r = await safeAction(action);
      after(r);
      if (!r.error) router.refresh();
    });
  const copy = () => run(() => copyTwinSetupAction(systemId), setDone);
  const notNow = () => {
    setLater(true);
    start(async () => void (await safeAction(() => dismissTwinSetupAction(systemId))));
  };
  const undo = () => done?.batchId && run(() => undoTwinSetupAction(done.batchId!), (r) => setDone(r.error ? { ...done, error: r.error } : { message: r.message, undone: true }));

  if (done) {
    return (
      <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm ${done.error ? "border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/50 dark:bg-rose-500/15 dark:text-rose-300" : "border-accent/40 bg-accent/5 text-fg-2"}`}>
        <span className="min-w-0 flex-1">{done.error ?? done.message}</span>
        {done.batchId && !done.undone && !done.error && (
          <button type="button" className="btn" disabled={pending} onClick={undo}>
            Undo
          </button>
        )}
        <button type="button" aria-label="Close" className="btn h-9 w-9 justify-center px-0" onClick={() => setDone(null)}>
          ✕
        </button>
      </div>
    );
  }

  if (offer.card && !later) {
    const changed = offer.changed.length;
    return (
      <div className="space-y-2 rounded-lg border border-accent/40 bg-accent/5 p-3 text-sm">
        <p className="text-fg">
          <span className="font-semibold">{offer.twin}</span> has <span className="tabular-nums">{offer.unchanged}</span> of these <span className="tabular-nums">{offer.total}</span> parts unchanged. Copy their setup from {offer.robot}?
        </p>
        <p className="text-xs text-muted">
          Names, part numbers, type, material, processes, COTS links, notes, drawings, QA lines and files, only where a part has none of its own. Statuses and counts stay.
          {changed > 0 && ` ${changed} ${changed === 1 ? "part changed shape and stays" : "parts changed shape and stay"} as ${changed === 1 ? "it is" : "they are"}: ${offer.changed.slice(0, 5).join(", ")}${changed > 5 ? "…" : ""}.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary active:scale-[0.98]" disabled={pending} onClick={copy}>
            {pending ? "Copying…" : "Copy setup"}
          </button>
          <button type="button" className="btn active:scale-[0.98]" disabled={pending} onClick={notNow}>
            Not now
          </button>
        </div>
      </div>
    );
  }

  if (!offer.copyable) return null;
  return (
    <button type="button" className="btn active:scale-[0.98]" disabled={pending} onClick={copy} title={`${offer.copyable} of ${offer.twin}'s unchanged parts have setup to copy`}>
      {pending ? "Copying…" : `Copy setup from ${offer.robot}`}
      <span className="text-xs text-muted tabular-nums">{offer.copyable}</span>
    </button>
  );
}
