"use client";

import { memo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { ChangeRow, SystemChanges } from "@/lib/versions/versionDiff";

// What changed between the two versions being compared, as a list (Harel, 2026-12-29: Compare only
// said "4 changed" and people hunted for them): by system, a press shows the part close up with the
// rest faint, a press again shows everything. On a phone, once a part is shown the list steps aside
// for one line with ‹ ›, so the part isn't under it.

const KIND: Record<ChangeRow["kind"], { text: string; tone: string }> = {
  added: { text: "Added", tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" },
  changed: { text: "Changed", tone: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  removed: { text: "Removed", tone: "bg-red-500/15 text-red-700 dark:text-red-300" },
  moved: { text: "Moved", tone: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
};

// Parts that only moved are many when one thing they sit on moved: folded past this many.
const MANY_MOVED = 6;

export type ShownChange = { system: string; key: string; kind: ChangeRow["kind"] };

export const ChangeList = memo(function ChangeList({
  systems,
  shown,
  onShow,
  onClose,
  phone,
}: {
  systems: SystemChanges[];
  shown: ShownChange | null;
  onShow: (c: ShownChange | null) => void;
  onClose: () => void;
  phone: boolean;
}) {
  const all = systems.flatMap((s) => s.rows.map((r) => ({ system: s.id, name: s.name, row: r })));
  const at = shown ? all.findIndex((x) => x.system === shown.system && x.row.key === shown.key) : -1;
  if (phone && at >= 0) {
    const step = (by: number) => {
      const next = all[(at + by + all.length) % all.length];
      onShow({ system: next.system, key: next.row.key, kind: next.row.kind });
    };
    const { row, name } = all[at];
    return (
      <div className="flex w-full items-center gap-1 rounded-lg border border-line bg-surface/95 p-1 text-sm shadow-md backdrop-blur">
        <button type="button" onClick={() => step(-1)} aria-label="Previous change" className={arrow}>
          <Icon name="chevron" className="h-4 w-4 rotate-180" />
        </button>
        <button type="button" onClick={() => onShow(null)} title="Back to the list" className="press min-h-10 min-w-0 flex-1 text-left">
          <span className="flex items-center gap-1.5">
            <span className="shrink-0 text-xs text-subtle tabular-nums">
              {at + 1}/{all.length}
            </span>
            <span translate="no" className="truncate font-semibold">{row.name}</span>
          </span>
          <span className="flex items-center gap-1.5 text-xs text-subtle">
            <What row={row} />
            <span translate="no" className="truncate">{name}</span>
          </span>
        </button>
        <button type="button" onClick={() => step(1)} aria-label="Next change" className={arrow}>
          <Icon name="chevron" className="h-4 w-4" />
        </button>
      </div>
    );
  }
  return (
    <section
      aria-label="What changed"
      className="flex max-h-[32dvh] w-full flex-col overflow-hidden rounded-lg border border-line bg-surface/95 text-sm shadow-md backdrop-blur lg:absolute lg:top-17 lg:left-3 lg:z-20 lg:max-h-[calc(100%-11rem)] lg:w-72"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-line py-1 pr-1 pl-3">
        <h2 className="min-w-0 flex-1 truncate font-semibold">What changed</h2>
        <button type="button" onClick={onClose} aria-label="Close the list" title="Close the list" className="press flex h-8 w-8 items-center justify-center rounded-md text-subtle hover:bg-raised hover:text-fg pointer-coarse:h-9 pointer-coarse:w-9">
          <Icon name="close" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain">
        {!all.length && <p className="px-3 py-3 text-muted">Every part is the same, in the same place.</p>}
        {systems.map((s) => (
          <System key={s.id} s={s} shown={shown?.system === s.id ? shown.key : null} onShow={onShow} />
        ))}
      </div>
    </section>
  );
});

const arrow = "press flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-fg-2 hover:bg-raised active:scale-[0.98]";

function System({ s, shown, onShow }: { s: SystemChanges; shown: string | null; onShow: (c: ShownChange | null) => void }) {
  const [allMoved, setAllMoved] = useState(false);
  const moved = s.rows.filter((r) => r.kind === "moved").length;
  const fold = !allMoved && moved > MANY_MOVED;
  const rows = fold ? s.rows.filter((r) => r.kind !== "moved" || r.key === shown) : s.rows;
  return (
    <div className="border-b border-line pb-1 last:border-b-0">
      <h3 className="sticky top-0 z-[1] flex items-center gap-2 bg-surface px-3 py-1.5 text-xs font-semibold text-muted">
        <span translate="no" className="min-w-0 truncate">{s.name}</span>
        {s.whole && <span className={`rounded-full px-1.5 py-0.5 text-[0.6875rem] ${KIND[s.whole].tone}`}>{s.whole === "added" ? "New system" : "System removed"}</span>}
        <span className="ml-auto font-mono font-normal text-subtle tabular-nums">{s.rows.length}</span>
      </h3>
      <ul>
        {rows.map((r) => (
          <li key={r.key}>
            <button
              type="button"
              aria-pressed={shown === r.key}
              onClick={() => onShow(shown === r.key ? null : { system: s.id, key: r.key, kind: r.kind })}
              className={`press flex min-h-9 w-full items-center gap-2 px-3 py-1 text-left hover:bg-raised ${shown === r.key ? "bg-accent/30 font-semibold" : ""}`}
            >
              <span translate="no" className="min-w-0 flex-1 break-words">{r.name}</span>
              <What row={r} />
            </button>
          </li>
        ))}
      </ul>
      {fold && (
        <button type="button" onClick={() => setAllMoved(true)} className="press min-h-9 w-full px-3 text-left text-xs font-semibold text-accent-hover hover:underline">
          {`+ ${moved} parts that only moved`}
        </button>
      )}
    </div>
  );
}

// "×2 → ×4", "×3", "2 of 8" beside what happened to it.
function What({ row }: { row: ChangeRow }) {
  const k = KIND[row.kind];
  const n = row.was != null ? `×${row.was} → ×${row.copies}` : row.kind === "moved" && row.moved && row.moved < row.copies ? `${row.moved}/${row.copies}` : row.copies > 1 ? `×${row.copies}` : null;
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      {n && <span className="font-mono text-xs text-subtle tabular-nums">{n}</span>}
      <span className={`rounded-full px-1.5 py-0.5 text-[0.6875rem] font-semibold ${k.tone}`} title={row.unsure ? "Its file changed, and the shapes couldn't be compared" : undefined}>
        {row.kind === "changed" && row.was != null && !row.shape ? "Amount" : k.text}
        {row.unsure ? "?" : ""}
      </span>
    </span>
  );
}
