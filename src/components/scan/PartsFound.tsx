"use client";

// The BOM parts Scan thinks it sees (Harel, 2026-12-28): each with its picture, name, system, status and where it's
// kept. A press opens the part's window; a bought part's opens its inventory item. The robot and the measured
// longest side narrow the list as they change: both belong to the caller, which asks the finder again.
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { KEPT_IN_COLOR } from "@/lib/parts/keptIn";
import { he } from "@/components/shell/Hebrew";
import type { FoundPart, ScanRobot } from "@/lib/data/partLooks";

// The millimetres typed in the longest-side box; null while it's empty or not a size.
export function longestMm(text: string): number | null {
  const n = Number(text.trim().replace(",", "."));
  return text.trim() && n > 0 && n < 10_000 ? n : null;
}

export function PartsFound({
  parts,
  loading = false,
  robots,
  robot,
  onRobot,
  longest,
  onLongest,
  onPick,
  unread = 0,
}: {
  parts: FoundPart[]; // best first
  loading?: boolean;
  robots: { now: ScanRobot[]; old: ScanRobot[] }; // the ones that can be picked: in use, and in the Old folder
  robot: string | null; // null: all of them
  onRobot: (id: string | null) => void;
  longest: string; // as typed
  onLongest: (text: string) => void;
  onPick?: (part: FoundPart) => void; // pressed, before its window opens: likely what the camera saw
  unread?: number; // parts whose 3D shape nobody's computer has read yet: what's listed may only look like it
}) {
  const { openItem } = useInventoryPopup();
  const open = (p: FoundPart) => {
    onPick?.(p);
    if (p.itemId) openItem(p.itemId);
    else void openPartWindow(p.id);
  };
  const names = (list: ScanRobot[]) =>
    list.map((r) => (
      <option key={r.id} value={r.id} translate="no">
        {r.name}
      </option>
    ));
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold text-muted">{loading ? "Looking…" : "Parts of the robots"}</h3>
      <div className="flex flex-wrap items-center gap-2">
        {robots.now.length + robots.old.length > 1 && (
          <select value={robot ?? ""} onChange={(e) => onRobot(e.target.value || null)} aria-label="Which robot is it from?" className="input min-h-11 w-40 flex-1 font-semibold">
            <option value="">All robots</option>
            {names(robots.now)}
            {robots.old.length > 0 && <optgroup label={he("Old")}>{names(robots.old)}</optgroup>}
          </select>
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
        <p className="panel p-4 text-sm text-muted">{longestMm(longest) ? "No part of that size looks like it." : robot ? "Nothing on this robot looks like it. Try All robots, or turn the part." : "Turn the part and scan it again."}</p>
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
                <span translate="no" dir="auto" className="block truncate text-sm text-muted">{robot ? p.system : `${p.robot} · ${p.system}`}</span>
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
          </li>
        ))}
      </ul>

      {!loading && unread > 0 && (
        <p className="text-sm text-muted">{unread === 1 ? "1 part can't be found yet: its 3D shape hasn't been read." : `${unread} parts can't be found yet: their 3D shapes haven't been read.`}</p>
      )}
    </div>
  );
}
