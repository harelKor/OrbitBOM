import { CheckIcon } from "@/components/ui/CheckBadge";
import type { DrawingCheck } from "@/lib/drawing/checks";
import type { PartKind } from "@/lib/parts/kind";

const TITLES: Record<Extract<PartKind, "plate" | "tube" | "turned">, string> = { plate: "Plate", tube: "Tube", turned: "Turned part" };

// The drawing's checklist beside the sheet (Harel, 2026-12-22): the part type's lines, then the
// ones for every drawing. A line the app sees on the drawing is ticked by itself and unticks when
// the dimension or note goes; the others are ticked by hand and saved with the drawing.
export function DrawingChecklist({ kind, checks, onTick }: { kind: keyof typeof TITLES; checks: DrawingCheck[]; onTick: (id: string, on: boolean) => void }) {
  const left = checks.filter((c) => !c.done).length;
  return (
    <section aria-label="Drawing checklist" className={`rounded-lg border p-2.5 ${left ? "border-amber-400/40 bg-amber-400/[0.05]" : "border-emerald-400/40 bg-emerald-400/[0.06]"}`}>
      <div className="flex items-baseline gap-2">
        <h3 className="flex-1 text-sm font-semibold text-white">Drawing checklist</h3>
        <span className={`font-mono text-xs tabular-nums ${left ? "text-amber-200" : "text-emerald-300"}`}>
          {checks.length - left}/{checks.length}
        </span>
      </div>
      {[checks.filter((c) => !c.every), checks.filter((c) => c.every)].map((list, i) => (
        <div key={i} className="mt-2">
          <div className="text-xs font-medium text-white/50">{i ? "Every drawing" : TITLES[kind]}</div>
          <ul>
            {list.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={c.done}
                  aria-disabled={c.seen}
                  onClick={() => !c.seen && onTick(c.id, !c.done)}
                  title={c.seen ? "The app sees it on the drawing" : undefined}
                  className={`press flex min-h-8 w-full items-center gap-2 rounded-md px-1 py-1 text-left pointer-coarse:min-h-11 ${c.seen ? "cursor-default" : "hover:bg-white/5"}`}
                >
                  <span aria-hidden className={`flex h-[1.125rem] w-[1.125rem] shrink-0 items-center justify-center rounded border ${c.done ? "border-emerald-400 bg-emerald-500 text-white" : "border-white/30"}`}>
                    {c.done && <CheckIcon className="h-3 w-3" />}
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">
                    <span className={c.done ? "text-white/60" : "text-white"}>{c.text}</span>
                    {c.hint && !c.done && <span className="block text-xs text-white/45">{c.hint}</span>}
                  </span>
                  {c.seen && <span className="shrink-0 text-xs text-white/40">Auto</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
