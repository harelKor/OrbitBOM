"use client";

import type { PiecesAnswer } from "@/lib/versions/fabUpdate";

// Pieces already made when the part's shape changed: still good, or made again (Harel, 2026-12-25)?
// `value`: the answer picked, where it is saved later (the Commit window); a second tap clears it.
export function OldPiecesQuestion({ made, value, disabled, onPick }: { made: number; value?: PiecesAnswer; disabled?: boolean; onPick: (answer: PiecesAnswer | undefined) => void }) {
  const button = (answer: PiecesAnswer, label: string, title: string) => (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={value === answer}
      title={title}
      onClick={() => onPick(value === answer ? undefined : answer)}
      className={`press h-9 rounded-lg border px-3 text-sm font-bold disabled:opacity-60 ${value === answer ? "border-red-600 bg-red-600 text-white" : "border-line-strong bg-surface text-fg hover:border-red-500"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
      <p className="font-semibold">{made === 1 ? "1 piece is made at the old shape. Is it still good?" : `${made} pieces are made at the old shape. Are they still good?`}</p>
      <div className="flex flex-wrap gap-2">
        {button("good", "Still good", "The pieces stay counted")}
        {button("again", "Make again", "Every piece is made again from the first process")}
      </div>
    </div>
  );
}
