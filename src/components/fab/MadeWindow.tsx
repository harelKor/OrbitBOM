"use client";

import { Dialog } from "@/components/Dialog";
import type { PartChanges } from "@/lib/parts/changes";
import { POST_PROCESSING, atProcess } from "./fabModel";

// After "All made" on a Work card: the count is saved already, held at the machine (as the card's own
// "Move to QA?" does), so closing this loses nothing and the card offers both again.
export function MadeWindow({ count, onPick, onClose }: { count: number; onPick: (changes: PartChanges) => void; onClose: () => void }) {
  const btn = "min-h-12 w-full justify-center text-base font-bold active:scale-[0.98]";
  return (
    <Dialog open onClose={onClose} title="Move to QA?">
      <div className="space-y-2">
        <p className="pb-1 text-sm text-fg-2">{count === 1 ? "The part is made. CAD checks it next." : `All ${count} parts are made. CAD checks them next.`}</p>
        <button type="button" autoFocus className={`btn-primary ${btn}`} onClick={() => onPick(TO_QA)}>
          Move to QA
        </button>
        <button type="button" className={`btn ${btn}`} onClick={() => onPick(TO_POST)}>
          Post processing first
        </button>
        <button type="button" className="press min-h-9 w-full text-sm font-semibold text-muted hover:text-fg active:scale-[0.98]" onClick={onClose}>
          Not yet
        </button>
      </div>
    </Dialog>
  );
}

export const TO_QA: PartChanges = { qaHeld: false };
export const TO_POST: PartChanges = atProcess(POST_PROCESSING);
