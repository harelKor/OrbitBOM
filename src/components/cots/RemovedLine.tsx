"use client";

import { Badge } from "@/components/ui/Badge";

// An order line whose part CAD removed or swapped while it was on its way (Harel, 2026-12-31): the
// units still come, so it stays in Orders with this tag until they go to the shelf or the order is
// cancelled. `shelf` false: a part bought as its Process 1, which has no place on the shelf.
export type RemovedProps = { shelf: boolean; onReceive?: () => void; onCancel?: () => void };

export function RemovedTag() {
  return (
    <Badge tone="warn" className="shrink-0" title="The robot doesn't need it any more, but it is still on order">
      Removed from CAD
    </Badge>
  );
}

export function RemovedButtons({ removed, compact = false }: { removed: RemovedProps; compact?: boolean }) {
  if (!removed.onReceive && !removed.onCancel) return null;
  const size = compact ? "min-h-8 px-2.5 text-xs pointer-coarse:min-h-9" : "min-h-10 flex-1 px-3 text-sm";
  const press = (run: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    run();
  };
  return (
    <span className={`flex flex-wrap items-center gap-1.5 ${compact ? "" : "w-full"}`}>
      {removed.onReceive && (
        <button type="button" className={`btn-primary justify-center whitespace-nowrap active:scale-[0.98] ${size}`} onClick={press(removed.onReceive)}>
          {removed.shelf ? "Receive to the shelf" : "It arrived"}
        </button>
      )}
      {removed.onCancel && (
        <button type="button" className={`btn justify-center whitespace-nowrap active:scale-[0.98] ${compact ? size : "min-h-10 px-3 text-sm"}`} onClick={press(removed.onCancel)} aria-label="Cancel this order">
          Cancel
        </button>
      )}
    </span>
  );
}
