"use client";

import { Icon } from "@/components/ui/Icon";
import type { Live } from "@/lib/panel/live";
import { pagesOf, type Entry } from "../pages";

// What OrbitParts can do on the open tab, behind one button of the strip (Harel, 2027-01-01): the first page's own list,
// and the two that work in the strip itself.
// `full`: this copy of the extension can draw and change the document; an old one gets what works without.
export function Tools({ full, holes, live, neighbours, onNeighbours, onPage, onClose }: { full: boolean; holes: { one: boolean; run: () => void } | null; live: Live | null; neighbours: boolean; onNeighbours: () => void; onPage: (page: string) => void; onClose: () => void }) {
  const { moves, makes, looks } = pagesOf({ full, system: !!live?.link?.systemId, model: live?.link?.model ?? null, robot: !!live?.robot });
  const wholeRobot = live?.link?.model === "final" && !live.link.systemId;
  const mine: Record<string, () => void> = { holes: () => holes?.run(), neighbours: onNeighbours };
  const groups: Entry[][] = [
    moves,
    [...makes, ...(holes ? [{ key: "holes", label: "Check holes", sub: holes.one ? "The picked part's, against our sizes" : "Every part's, against our sizes", icon: "locate" as const }] : [])],
    [...(full && live?.robot && !wholeRobot ? [{ key: "neighbours", label: "Neighbours", sub: neighbours ? "Shown now" : "The other systems around this one", icon: "cube" as const }] : []), ...looks],
  ].filter((g) => g.length);
  return (
    <div className="border-b border-line py-1">
      {groups.map((g, i) => (
        <ul key={i} className={`px-1.5 py-1 ${i ? "border-t border-line/60" : ""}`}>
          {g.map((t) => (
            <li key={t.key}>
              <button
                onClick={() => {
                  onClose();
                  if (t.page) onPage(t.page);
                  else mine[t.key]();
                }}
                className="flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1 text-start hover:bg-raised"
              >
                <Icon name={t.icon} className="h-4 w-4 shrink-0 text-accent" />
                <b className="shrink-0">{t.label}</b>
                <span className="min-w-0 truncate text-xs text-muted">{t.sub}</span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
