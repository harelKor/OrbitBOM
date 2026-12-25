"use client";

import { usePathname } from "next/navigation";
import { useState, useTransition } from "react";
import { updateFabVersion } from "@/app/(app)/versions-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { toast } from "@/components/ui/Toaster";
import { LocalTime } from "@/components/ui/LocalTime";
import { fabStage } from "@/lib/fab";
import { oldPieces } from "@/lib/versions/oldPieces";
import type { PiecesAnswer } from "@/lib/versions/fabUpdate";
import { OldPiecesQuestion } from "./OldPieces";
import { safeAction } from "@/lib/safeAction";
import { partTitle, type CardPart } from "@/components/bom/types";

// A part changed by a committed version after it was released, while it is still on Shop Fab
// (Harel, 2026-12-22): its card, its window and Shop Fab warn, with "Update in Shop Fab", which
// moves its fab version to the latest (lib/versions/fabUpdate.ts; status unchanged).
// A part nobody is making any more is asked about its pieces instead (oldPieces.ts).
export const fabOutdated = (part: CardPart) => part.classification !== "cots" && !!part.fabLock?.outdated && fabStage(part) !== null;
export const fabTagged = (part: CardPart) => fabOutdated(part) || oldPieces(part) > 0;

// Shop Fab's own pages, so an update pressed there isn't announced back to Shop Fab.
const onShopFab = (path: string | null) => !!path && /^\/robots\/[^/]+\/fab(\/|$)/.test(path);

export function useFabUpdate(partId: string) {
  const path = usePathname();
  const [pending, start] = useTransition();
  const can = useCan("work");
  const [ask, setAsk] = useState<{ made: number; done?: () => void } | null>(null);
  const update = (done?: () => void, pieces?: PiecesAnswer) =>
    start(async () => {
      const r = await safeAction(() => updateFabVersion(partId, onShopFab(path) ? "shop_fab" : "bom", pieces));
      if (r.ask) return setAsk({ made: r.ask, done });
      setAsk(null);
      toast(r.error ?? r.message ?? "Updated.", !!r.error);
      if (!r.error) done?.();
    });
  // Pieces were made at the old shape: nothing changes until this is answered.
  const question = ask && (
    <Dialog open onClose={() => setAsk(null)} title="Pieces already made" width="w-[min(28rem,calc(100vw-2rem))]">
      <div className="text-sm">
        <OldPiecesQuestion made={ask.made} disabled={pending} onPick={(answer) => answer && update(ask.done, answer)} />
      </div>
    </Dialog>
  );
  return { update, pending, can, question };
}

// What changed between the released state and the BOM's latest, one line each. On Shop Fab the
// card's amount is the released one; `fabView.bomQuantity` keeps the BOM's.
type Line = { label: string; from?: string; to?: string };
function changeLines(part: CardPart): Line[] {
  const lock = part.fabLock;
  if (!lock) return [];
  const quantity = part.fabView?.bomQuantity ?? part.quantity;
  const lines: Line[] = [];
  if (lock.quantity !== quantity) lines.push({ label: "Amount", from: String(lock.quantity), to: String(quantity) });
  else if (lock.changed) lines.push({ label: "Its shape changed" });
  const name = partTitle(part);
  if (lock.partName && lock.partName !== name) lines.push({ label: "Name", from: lock.partName, to: name });
  if ((lock.material ?? null) !== (part.material ?? null)) lines.push({ label: "Material", from: lock.material ?? "—", to: part.material ?? "—" });
  return lines;
}

export function Triangle({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9v4M12 17h.01" />
    </svg>
  );
}

// The warning's text and its Update button: in the part window as a box, in the tag's window alone.
function FabChangedBody({ part, onUpdated }: { part: CardPart; onUpdated?: () => void }) {
  const { update, pending, can, question } = useFabUpdate(part.id);
  const lock = part.fabLock!;
  const lines = changeLines(part);
  const old = oldPieces(part);
  return (
    <div className="space-y-2">
      <p>
        {lock.bomLabel && lock.label ? `Committed in ${lock.bomLabel} after it was released at ${lock.label}.` : "A committed version changed it after it was released."}{" "}
        <span className="whitespace-nowrap">
          (<LocalTime at={lock.at} style="day" />)
        </span>
      </p>
      {lines.length > 0 && (
        <ul className="list-inside list-disc space-y-0.5 text-[0.8125rem]">
          {lines.map((l) => (
            <li key={l.label}>
              <span>{l.label}</span>
              {l.from !== undefined && (
                <>
                  {": "}
                  <span translate="no" className="tabular-nums">{`${l.from} → ${l.to}`}</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {question}
      {old > 0 && (can ? <OldPiecesQuestion made={old} disabled={pending} onPick={(answer) => answer && update(onUpdated, answer)} /> : <p className="font-semibold">{old === 1 ? "1 piece is made at the old shape." : `${old} pieces are made at the old shape.`}</p>)}
      {!old && <p className="font-semibold">Shop Fab still makes the released version.</p>}
      {can && !old && (
        <button
          type="button"
          disabled={pending}
          onClick={() => update(onUpdated)}
          className="press inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-sm font-bold text-white shadow-[0_0_10px_1px_rgba(220,38,38,0.35)] hover:bg-red-500 disabled:opacity-60"
          title="Shop Fab takes this part's latest version; its status stays"
        >
          {pending ? "Updating…" : "Update in Shop Fab"}
        </button>
      )}
    </div>
  );
}

// The part window's warning, at the top of its body.
export function FabChangedBox({ part }: { part: CardPart }) {
  if (!fabTagged(part)) return null;
  return (
    <div role="alert" className="flex gap-2.5 rounded-xl border-2 border-red-500/70 bg-red-500/10 px-3 py-2.5 text-sm text-red-900 dark:text-red-100">
      <Triangle className="mt-0.5 h-5 w-5 text-red-500" />
      <div className="min-w-0 flex-1">
        <p className="font-bold text-red-600 dark:text-red-300">Changed after release</p>
        <FabChangedBody part={part} />
      </div>
    </div>
  );
}

// The card's red Changed tag (BOM and Shop Fab cards and rows): a tap opens the warning with Update.
export function FabChangedTag({ part, size = "md" }: { part: CardPart; size?: "sm" | "md" }) {
  const [open, setOpen] = useState(false);
  if (!fabTagged(part)) return null;
  const tag = size === "sm" ? "px-2 py-0.5 text-[0.625rem]" : "px-2.5 py-0.5 text-[0.6875rem]";
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={`pointer-events-auto inline-flex items-center gap-1 rounded-full bg-red-600 font-bold tracking-wide text-white uppercase shadow-[0_0_10px_2px_rgba(220,38,38,0.45)] hover:bg-red-500 active:scale-[0.98] pointer-coarse:min-h-9 ${tag}`}
        title={`Changed in the BOM since it was released${part.fabLock?.label ? ` at ${part.fabLock.label}` : ""}.${oldPieces(part) ? "" : " Shop Fab still shows the released version."}`}
      >
        <Triangle className="h-3 w-3" />
        Changed
      </button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title="Changed after release" width="w-[min(28rem,calc(100vw-2rem))]">
          <div className="text-sm" onClick={(e) => e.stopPropagation()}>
            <p translate="no" className="mb-2 font-semibold">
              {partTitle(part)}
            </p>
            <FabChangedBody part={part} onUpdated={() => setOpen(false)} />
          </div>
        </Dialog>
      )}
    </>
  );
}
