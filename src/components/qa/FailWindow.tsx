"use client";
import { midStatus } from "@/config/statuses";

import { useState } from "react";
import { startQaPhoto } from "@/app/(app)/qa-actions";
import { Dialog } from "@/components/Dialog";
import { PhotoButtons } from "@/components/inventory/photo";
import { he } from "@/components/shell/Hebrew";
import { Notice } from "@/components/ui/Notice";
import { StepButton } from "@/components/ui/Stepper";
import { sizeOf, type QaFailOutcome, type QaLine } from "@/lib/qa/checklist";
import type { PartQa } from "@/lib/qa/qa";

export type FailWay = QaFailOutcome | "ask";

// What the failed lines write in the note by themselves.
const failedNote = (l: QaLine) => `${he("Failed")}: ${l.text}${sizeOf(l) ? ` (${sizeOf(l)})` : ""}`;

// Sending a part back from its QA (Harel, 2026-12-27): the note with the failed lines already in it,
// how many pieces, and Confirm. From the Fail button ("ask") it isn't said yet how, so the two
// ways stand in Confirm's place. A photo of what's wrong goes to the maker with it (Harel, 2026-12-31).
export function FailWindow({ way, failed, pieces, pending, error, onClose, onSend }: { way: FailWay; failed: QaLine[]; pieces: PartQa["pieces"]; pending: boolean; error: string | null; onClose: () => void; onSend: (outcome: QaFailOutcome, note: string | null, bad: number, photo: string | null) => void }) {
  const [photo, setPhoto] = useState<{ key: string; preview: string } | null>(null);
  const [auto] = useState(() => failed.map(failedNote));
  const [note, setNote] = useState(() => (auto.length ? `${auto.join("\n")}\n` : ""));
  const [typed, setTyped] = useState(String(pieces.failed));
  const secondary = way === "Secondary Production"; // a new design: for all the pieces
  const bad = secondary ? pieces.count : Number(typed);
  const badOk = Number.isInteger(bad) && bad >= 1 && bad <= pieces.count;
  const setBad = (n: number) => setTyped(String(Math.min(Math.max(n, 1), pieces.count)));
  const ready = !pending && badOk && (!!note.trim() || failed.length > 0);
  // The failed lines are saved as such: only what the checker wrote goes with them as the note.
  const send = (outcome: QaFailOutcome) =>
    onSend(
      outcome,
      note
        .split("\n")
        .filter((l) => !auto.includes(l.trim()))
        .join("\n")
        .trim() || null,
      bad,
      photo?.key ?? null,
    );
  const confirm = "btn min-h-12 justify-center border-rose-600 bg-rose-600 text-base font-semibold text-white hover:bg-rose-700 active:scale-[0.98] disabled:opacity-40";
  const title = way === "ask" ? "Fail" : way === "In Order List" ? "Order again" : midStatus(secondary ? "Secondary Production" : "Reproduction");
  return (
    <Dialog open onClose={onClose} title={title} sheet>
      <div className="space-y-3">
        <label className="block text-sm text-muted">
          What&apos;s wrong
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} maxLength={1500} dir="auto" placeholder="What's wrong, what to change" className="input mt-1 w-full resize-none text-base text-fg" />
        </label>
        {photo ? (
          <div className="relative w-fit">
            {/* eslint-disable-next-line @next/next/no-img-element -- the phone's own picture */}
            <img src={photo.preview} alt="" className="h-24 w-24 rounded-lg object-cover" />
            <button
              type="button"
              aria-label="Remove photo"
              onClick={() => setPhoto(null)}
              className="press absolute -top-2 -right-2 flex h-9 w-9 items-center justify-center rounded-full bg-surface text-fg shadow-md active:scale-[0.98]"
            >
              ✕
            </button>
          </div>
        ) : (
          <PhotoButtons startUpload={startQaPhoto} onPhoto={setPhoto} />
        )}
        {secondary && <p className="text-sm text-muted">{pieces.count > 1 ? `All ${pieces.count} pieces. CAD changes the part, then releases it again.` : "CAD changes the part, then releases it again."}</p>}
        {!secondary && pieces.count > 1 && (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 text-sm font-medium text-fg">How many failed?</span>
            <StepButton step={-1} size="md" quiet label="One less failed" disabled={bad <= 1} onClick={() => setBad(bad - 1)} />
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value.replace(/[^\d]/g, ""))}
              onFocus={(e) => e.currentTarget.select()}
              inputMode="numeric"
              aria-label="How many failed"
              className="input h-9 w-14 px-1 text-center font-mono text-base font-bold tabular-nums pointer-coarse:h-11"
            />
            <span className="font-mono text-sm text-muted tabular-nums">/ {pieces.count}</span>
            <StepButton step={1} size="md" quiet label="One more failed" disabled={bad >= pieces.count} onClick={() => setBad(bad + 1)} />
          </div>
        )}
        {!badOk && <p className="text-xs text-bad">{`Between 1 and ${pieces.count}.`}</p>}
        {error && <Notice tone="error">{error}</Notice>}
        {way !== "ask" || pieces.again === "order" ? (
          <button type="button" className={`${confirm} w-full`} disabled={!ready} onClick={() => send(way === "ask" ? "In Order List" : way)}>
            {way === "ask" ? "Order again" : "Confirm"}
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={confirm} disabled={!ready || bad < pieces.count} title={bad < pieces.count ? "Secondary Production is for all the pieces. The ones that failed can be made again." : undefined} onClick={() => send("Secondary Production")}>
              {midStatus("Secondary Production")}
            </button>
            <button type="button" className={confirm} disabled={!ready} onClick={() => send("Reproduction")}>
              Reproduction
            </button>
          </div>
        )}
      </div>
    </Dialog>
  );
}
