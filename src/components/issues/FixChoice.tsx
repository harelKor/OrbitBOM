"use client";

import { fixOptions, type FixKind, type InPlace } from "@/lib/issues/rules";

// What goes in a broken part's place, each choice with what there is of it. One that hasn't enough
// stays in the list, greyed, so it's clear why it can't be picked.
export function FixChoice({ place, n, value, onPick, disabled = false }: { place: InPlace; n: number; value: FixKind | null; onPick: (fix: FixKind | null) => void; disabled?: boolean }) {
  const row = (key: FixKind | null, ok: boolean, title: string, detail: string | null) => (
    <button
      key={key ?? "later"}
      type="button"
      role="radio"
      aria-checked={value === key}
      disabled={disabled || (!ok && value !== key)}
      onClick={() => value !== key && onPick(key)}
      className={`press flex min-h-11 w-full items-center gap-3 rounded-lg border px-3 py-1.5 text-left text-sm active:scale-[0.98] disabled:opacity-50 ${
        value === key ? "border-accent bg-accent/10 font-semibold text-fg" : "border-line-strong bg-surface text-fg-2 hover:border-accent/50"
      }`}
    >
      <span aria-hidden className={`h-4 w-4 shrink-0 rounded-full border-2 ${value === key ? "border-accent bg-accent shadow-[inset_0_0_0_2px_var(--color-surface)]" : "border-line-strong"}`} />
      <span className="min-w-0 flex-1">{title}</span>
      {detail && <span className="shrink-0 text-xs font-normal text-muted tabular-nums">{detail}</span>}
    </button>
  );
  const titles: Record<FixKind, string> = { spare: "Use a spare", shelf: "Take from the shelf", make: place.bought ? "Order a new one" : "Make a new one", repair: "Repair this one" };
  return (
    <div role="radiogroup" aria-label="What goes in its place" className="space-y-1.5">
      {fixOptions(place, n).map((o) =>
        row(o.key, o.ok, titles[o.key], o.key === "spare" ? (place.spares ? `${place.spares} left` : "None left") : o.key === "shelf" ? (place.shelf ? `${place.shelf} left` : "None left") : null),
      )}
      {!!place.wrongSpares && (
        <p className="px-1 text-xs font-semibold text-warn">{place.wrongSpares === 1 ? "1 spare is another version than the robot's part, so it may not fit." : `${place.wrongSpares} spares are another version than the robot's part, so they may not fit.`}</p>
      )}
      {place.makeDenied && <p className="px-1 text-xs text-muted">{place.makeDenied}</p>}
      {row(null, true, "Decide later", null)}
    </div>
  );
}
