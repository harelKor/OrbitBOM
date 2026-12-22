"use client";

import { useState } from "react";
import { COTS_LINK_REQUIRED } from "@/lib/parts/cotsLink";
import { FAB_SETUP_REQUIRED, missingFabSetup } from "@/lib/parts/fabSetup";
import { LATHE_NEEDS_DRAWING } from "@/lib/parts/kind";
import { isUnreleased } from "@/lib/status";
import { heldBack, latheWithoutDrawing, ReleaseChecklist, unlinkedCots } from "./ReleaseChecklist";
import type { CardPart } from "./types";

// The status Release gives the selected parts.
export const RELEASED_STATUS = "Released";

function UnplacedWarning({ count }: { count: number }) {
  return (
    <p role="alert" className="flex items-center gap-2 rounded-md border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-500">
      <span aria-hidden className="font-bold">✕</span>
      <span>
        {FAB_SETUP_REQUIRED} <span className="font-mono tabular-nums">{count}</span> selected {count === 1 ? "part has" : "parts have"} none and won&apos;t be released.
      </span>
    </p>
  );
}

function AlreadyNote({ count }: { count: number }) {
  return (
    <p className="flex items-center gap-2 rounded-md border border-line-strong bg-raised/60 px-3 py-2 text-sm text-muted">
      <span className="font-mono tabular-nums">{count}</span> selected {count === 1 ? "part is" : "parts are"} released already and stay{count === 1 ? "s" : ""} as {count === 1 ? "it is" : "they are"}.
    </p>
  );
}

function UnlinkedWarning({ count }: { count: number }) {
  return (
    <p role="alert" className="flex items-center gap-2 rounded-md border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-500">
      <span aria-hidden className="font-bold">✕</span>
      <span>
        {COTS_LINK_REQUIRED} <span className="font-mono tabular-nums">{count}</span> selected COTS {count === 1 ? "part isn't" : "parts aren't"} linked and won&apos;t be released.
      </span>
    </p>
  );
}

function LatheWarning({ count }: { count: number }) {
  return (
    <p role="alert" className="flex items-center gap-2 rounded-md border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-500">
      <span aria-hidden className="font-bold">✕</span>
      <span>
        {LATHE_NEEDS_DRAWING} <span className="font-mono tabular-nums">{count}</span> selected {count === 1 ? "part has" : "parts have"} none and won&apos;t be released.
      </span>
    </p>
  );
}

// Release on a system page: select parts, then Release opens the checklist and Confirm Release
// marks them Released. Parts To Fab can't place (no machine or material), lathe parts with no
// drawing and COTS parts with no inventory item are left out (onRelease gets the ids that may be released); the server refuses
// them too (statusChangeDenied, Harel 2026-11-13).
export function ReleaseBar({ count, selected, total, onRelease, onRemove, onSelectAll, onDone }: { count: number; selected: CardPart[]; total: number; onRelease: (ids: string[]) => void; onRemove: (id: string) => void; onSelectAll: () => void; onDone: () => void }) {
  const fresh = selected.filter(isUnreleased);
  const already = selected.length - fresh.length;
  const unplaced = fresh.filter(missingFabSetup).length;
  const unlinked = fresh.filter(unlinkedCots).length;
  const lathe = fresh.filter((p) => heldBack(p) && latheWithoutDrawing(p) && !missingFabSetup(p)).length;
  const releasable = selected.filter((p) => !heldBack(p));
  const releaseCount = releasable.length;
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="fixed bottom-0 left-[var(--shell-left)] right-[var(--shell-right)] z-40 border-t border-line-strong bg-surface/95 p-3 backdrop-blur">
      {(unplaced > 0 || unlinked > 0 || lathe > 0 || already > 0) && (
        <div className="mx-auto mb-2 flex max-w-5xl flex-col gap-2">
          {already > 0 && <AlreadyNote count={already} />}
          {unlinked > 0 && <UnlinkedWarning count={unlinked} />}
          {unplaced > 0 && <UnplacedWarning count={unplaced} />}
          {lathe > 0 && <LatheWarning count={lathe} />}
        </div>
      )}
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 text-sm">
        <span className="font-mono font-semibold tabular-nums">{count} selected</span>
        <button className="btn-primary active:scale-[0.98]" disabled={!releaseCount} onClick={() => setConfirming(true)}>
          Release
        </button>
        <button className="btn active:scale-[0.98]" onClick={onSelectAll}>
          Select all (<span className="font-mono tabular-nums">{total}</span>)
        </button>
        <button className="btn ml-auto active:scale-[0.98]" onClick={onDone}>
          Cancel
        </button>
      </div>
      {confirming && (
        <ReleaseChecklist
          count={releaseCount}
          parts={selected}
          bar
          onRemove={(id) => {
            if (selected.length === 1) setConfirming(false);
            onRemove(id);
          }}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onRelease(releasable.map((p) => p.id));
          }}
        >
          {already > 0 && <AlreadyNote count={already} />}
        </ReleaseChecklist>
      )}
    </div>
  );
}
