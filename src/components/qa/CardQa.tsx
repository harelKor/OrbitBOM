"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { undoQaApproval } from "@/app/(app)/qa-undo-actions";
import type { SaveFn } from "@/components/bom/fields";
import { toast } from "@/components/ui/Toaster";
import { partTitle, type CardPart } from "@/components/bom/types";
import { usePermissions } from "@/components/shell/ModeContext";
import { READY_FOR_QA } from "@/config/statuses";
import { safeAction } from "@/lib/safeAction";
import { computeStatus, qaNext } from "@/lib/status";
import { QaChecklist } from "./QaChecklist";

// "QA" on a part waiting for QA, on the BOM's own cards and rows (Harel, 2026-12-27; it was a section
// at the top of the system page). It opens the QA checklist; a part approved on this visit gets Undo
// until the page is left, which takes back the approval's own history batch: the part is as the QA
// found it, every process and count included. A merged row goes through its waiting parts one after
// another. CAD's only.
export function CardQa({ part }: { part: CardPart; save?: SaveFn }) {
  const { canReview } = usePermissions();
  const [checking, setChecking] = useState<CardPart[]>([]); // the one that's open, then those after it
  // Where the approval put it, and its history batch.
  const [approved, setApproved] = useState<{ to: string; batchId: string } | null>(null);
  const [undoing, startUndo] = useTransition();
  if (!canReview) return null;
  const status = computeStatus(part);
  const waiting = part.qaParts ?? (status === READY_FOR_QA ? [part] : []);
  const [open, ...after] = checking;
  // Only while it's still where the approval put it: moved on since, there's nothing to undo here.
  const undo = !waiting.length && !part.memberIds && approved?.to === status;
  if (!waiting.length && !undo && !open) return null;
  return (
    // The window is the page's own, not the card's: a card zooms and clips what's inside it.
    <span className="contents" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {undo ? (
        <button
          type="button"
          disabled={undoing}
          onClick={() =>
            startUndo(async () => {
              const r = await safeAction(() => undoQaApproval(approved!.batchId));
              if (r.error) toast(r.error, true);
              else setApproved(null);
            })
          }
          className="press flex h-9 shrink-0 items-center rounded-md border border-emerald-500 bg-surface/95 px-2.5 text-xs font-bold text-emerald-600 shadow-sm active:scale-[0.98]" aria-label={`Undo QA of ${partTitle(part)}`}>
          Undo
        </button>
      ) : (
        <button type="button" onClick={() => setChecking(waiting)} className="press flex h-9 shrink-0 items-center rounded-md border border-amber-500 bg-amber-400 px-3 text-sm font-extrabold text-amber-950 shadow-sm hover:bg-amber-300 active:scale-[0.98]" aria-label={`QA ${partTitle(part)}`}>
          QA
        </button>
      )}
      {open &&
        createPortal(
          <QaChecklist
            key={open.id}
            part={open}
            checkTo={qaNext(open)}
            onClose={() => setChecking([])}
            onDone={(outcome, batchId) => {
              if (outcome === "approved") setApproved(batchId ? { to: qaNext(open), batchId } : null);
              setChecking(outcome === "approved" ? after : []);
            }}
          />,
          document.body,
        )}
    </span>
  );
}
