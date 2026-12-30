"use client";

import { RELEASE_REASONS, stopsRelease, type ReleaseReason } from "./releaseReasons";
import type { CardPart } from "./types";

// What each count says. Red stops a release, amber only warns, green can go.
const LABEL: Record<ReleaseReason, string> = {
  ready: "ready to release",
  notLinked: "not linked",
  noSetup: "no machine or material",
  noDrawing: "no drawing",
  oldDrawing: "drawing out of date",
};
const ORDER: ReleaseReason[] = ["ready", ...RELEASE_REASONS.filter((r) => r !== "ready")];

// The system page's Release line (Harel, 2026-12-30): one compact line, while parts wait to be
// released, of how many could go and why the rest can't yet. Each count shows only those parts
// (`picked`; pressed again, every part again).
export function ReleaseLine({ blockers, picked, onPick }: { blockers: Record<ReleaseReason, CardPart[]>; picked: ReleaseReason | null; onPick: (reason: ReleaseReason | null) => void }) {
  const shown = ORDER.filter((r) => blockers[r].length > 0);
  if (!shown.length && !picked) return null;
  const tone = (r: ReleaseReason) =>
    r === "ready"
      ? "text-emerald-700 dark:text-emerald-300"
      : blockers[r].some((p) => stopsRelease(r, p))
        ? "text-rose-600 dark:text-rose-300"
        : "text-amber-700 dark:text-amber-300";
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
      {shown.map((r, i) => {
        const on = picked === r;
        return (
          <span key={r} className="inline-flex items-center gap-1">
            {i > 0 && <span aria-hidden className="text-subtle">·</span>}
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(on ? null : r)}
              title={on ? "Show all parts" : "Show only these parts"}
              className={`press inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium active:scale-[0.98] pointer-coarse:min-h-9 ${on ? "bg-accent text-white" : `hover:bg-raised ${tone(r)}`}`}
            >
              <span className="font-mono tabular-nums">{blockers[r].length}</span>
              <span>{LABEL[r]}</span>
            </button>
          </span>
        );
      })}
      {/* Everything picked was released since: the way back to every part. */}
      {picked && !shown.includes(picked) && (
        <button type="button" onClick={() => onPick(null)} className="press rounded-full px-2 py-0.5 font-medium text-accent hover:bg-raised active:scale-[0.98] pointer-coarse:min-h-9">
          Show all parts
        </button>
      )}
    </div>
  );
}
