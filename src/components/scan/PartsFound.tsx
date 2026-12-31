"use client";

// The BOM parts Scan thinks it sees (Harel, 2026-12-28): each with its picture, name, system, status and where it's
// kept. A press opens the part's window; a bought part's opens its inventory item. The robot narrows the list: it
// belongs to the caller, which compares again.
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { KEPT_IN_COLOR } from "@/lib/parts/keptIn";
import { he } from "@/components/shell/Hebrew";
import type { FoundPart, ScanRobot } from "@/lib/data/partShapes";

export function PartsFound({
  parts,
  clear = false,
  loading = false,
  robots,
  robot,
  onRobot,
  onPick,
  unread = 0,
}: {
  parts: FoundPart[]; // best first
  clear?: boolean; // the first one fits clearly better than the rest
  loading?: boolean;
  robots: { now: ScanRobot[]; old: ScanRobot[] }; // the ones that can be picked: in use, and in the Old folder
  robot: string | null; // null: all of them
  onRobot: (id: string | null) => void;
  onPick?: (partId: string) => void; // pressed, before its window opens: likely what the camera saw
  unread?: number; // parts whose 3D shape nobody's computer has read yet: what's listed may only be shaped like it
}) {
  const { openItem } = useInventoryPopup();
  const open = (p: FoundPart) => {
    onPick?.(p.id);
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
      {robots.now.length + robots.old.length > 1 && (
        <select value={robot ?? ""} onChange={(e) => onRobot(e.target.value || null)} aria-label="Which robot is it from?" className="input min-h-11 w-full font-semibold">
          <option value="">All robots</option>
          {names(robots.now)}
          {robots.old.length > 0 && <optgroup label={he("Old")}>{names(robots.old)}</optgroup>}
        </select>
      )}

      {!loading && parts.length === 0 && (
        <p className="panel p-4 text-sm text-muted">{robot ? "Nothing on this robot has this shape. Try All robots." : "No robot's part has this shape. Turn it over and scan it again."}</p>
      )}
      <ul className="space-y-2">
        {parts.map((p, n) => (
          <li key={p.id} className={`flex items-center gap-3 rounded-xl border bg-raised/60 p-2 ${clear && !n ? "border-accent" : "border-line"}`}>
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
