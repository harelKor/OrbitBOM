"use client";

// The BOM parts Scan thinks it sees (Harel, 2026-12-28): each with its picture, name, system, status and where it's
// kept. A press opens the part's window; a bought part's opens its inventory item. "This robot | All robots" and the
// measured longest side narrow the list as they change: both belong to the caller, which asks the finder again.
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { KEPT_IN_COLOR } from "@/lib/parts/keptIn";
import type { FoundPart } from "@/lib/data/partLooks";

export type PartScope = "robot" | "all";

// The millimetres typed in the longest-side box; null while it's empty or not a size.
export function longestMm(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() && n > 0 && n < 10_000 ? n : null;
}

export function PartsFound({
  parts,
  photo = null,
  loading = false,
  scope,
  onScope,
  robotName = null,
  longest,
  onLongest,
  onPick,
  onAgain,
  onNone,
  extra,
  bare = false,
  unread = 0,
}: {
  parts: FoundPart[]; // best first
  photo?: string | null;
  loading?: boolean;
  scope: PartScope;
  onScope?: (s: PartScope) => void; // left out: no switch (no robot in sight)
  robotName?: string | null;
  longest: string; // as typed
  onLongest: (text: string) => void;
  onPick?: (part: FoundPart) => void; // pressed, before its window opens: likely what the camera saw
  onAgain: () => void;
  onNone?: () => void;
  extra?: (part: FoundPart) => React.ReactNode; // a button of the caller's on a card, like Take on a bought part
  bare?: boolean; // inside Scan's own window, which has the photo and Scan again: a short heading only
  unread?: number; // parts whose 3D shape nobody's computer has read yet: what's listed may only look like it
}) {
  const { openItem } = useInventoryPopup();
  const open = (p: FoundPart) => {
    onPick?.(p);
    if (p.itemId) openItem(p.itemId);
    else void openPartWindow(p.id);
  };
  const tab = (s: PartScope, label: React.ReactNode) => (
    <button
      type="button"
      aria-pressed={scope === s}
      onClick={() => onScope?.(s)}
      className={`min-h-10 min-w-0 flex-1 truncate rounded-md px-3 text-sm font-semibold active:scale-[0.98] ${scope === s ? "bg-accent text-white" : "text-muted hover:text-fg"}`}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-3">
      {bare ? (
        <h3 className="text-sm font-semibold text-muted">{loading ? "Looking…" : "Parts of the robots"}</h3>
      ) : (
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local data: URL */}
        {photo && <img src={photo} alt="The photo" className="h-12 w-12 shrink-0 rounded-lg object-cover" />}
        <h3 className="min-w-0 flex-1 text-lg leading-tight font-semibold text-fg">{loading ? "Looking…" : parts.length === 1 ? "It's this part" : parts.length ? "Which part is it?" : "No part looks like it"}</h3>
        <button type="button" className="btn min-h-11 shrink-0 active:scale-[0.98]" onClick={onAgain}>
          ↺ Scan again
        </button>
      </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {onScope && (
          <div className="flex min-w-0 flex-1 basis-56 rounded-lg border border-line bg-raised p-0.5">
            {tab("robot", robotName ? <span translate="no">{robotName}</span> : "This robot")}
            {tab("all", "All robots")}
          </div>
        )}
        <input
          value={longest}
          onChange={(e) => onLongest(e.target.value)}
          inputMode="decimal"
          placeholder="Longest side, mm"
          aria-label="Longest side, mm"
          title="Measured the part? Only parts of that size are shown"
          className="input min-h-11 w-40 flex-1 tabular-nums"
        />
      </div>

      {!loading && parts.length === 0 && (
        <p className="panel p-4 text-sm text-muted">{longestMm(longest) ? "No part of that size looks like it." : scope === "robot" && onScope ? "Nothing on this robot looks like it. Try All robots, or turn the part." : "Turn the part and scan it again."}</p>
      )}
      <ul className="space-y-2">
        {parts.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-xl border border-line bg-raised/60 p-2">
            <button type="button" className="press flex min-w-0 flex-1 items-center gap-3 text-left active:scale-[0.98]" onClick={() => open(p)}>
              <span className="thumb-well flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg">
                {p.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                  <img src={p.thumbUrl} alt="" className="h-full w-full object-contain p-1" />
                ) : (
                  <Icon name="cube" className="h-7 w-7 text-subtle" />
                )}
              </span>
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex items-start gap-2">
                  <span dir="auto" translate="no" className="line-clamp-2 min-w-0 flex-1 leading-snug font-semibold break-words text-fg">{p.name}</span>
                  <span className="shrink-0 font-mono text-sm font-semibold text-muted tabular-nums" title="How many the robot needs">×{p.quantity}</span>
                </span>
                <span translate="no" className="block truncate text-sm text-muted">{scope === "all" || !onScope ? `${p.robot} · ${p.system}` : p.system}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status={p.status} label={p.statusLabel} />
                  {p.place && p.placeLabel && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-fg">
                      <span className="h-2 w-2 rounded-full" style={{ background: KEPT_IN_COLOR[p.place] }} />
                      {p.placeLabel}
                    </span>
                  )}
                  {p.belongs && <span className="text-xs text-muted">{`Belongs in ${p.belongs}`}</span>}
                </span>
              </span>
            </button>
            {extra?.(p)}
          </li>
        ))}
      </ul>

      {!loading && unread > 0 && (
        <p className="text-sm text-muted">{unread === 1 ? "1 part can't be found yet: its 3D shape hasn't been read." : `${unread} parts can't be found yet: their 3D shapes haven't been read.`}</p>
      )}
      {onNone && !loading && parts.length > 0 && (
        <button type="button" className="btn min-h-11 w-full justify-center active:scale-[0.98]" onClick={onNone}>
          None of these
        </button>
      )}
    </div>
  );
}
