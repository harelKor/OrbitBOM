"use client";

import { useEffect, useState } from "react";
import type { SceneTools } from "./types";

// Shown on every 3D view while parts are isolated (Harel, 2026-12-22: "keep a small pop up window
// with the ghosts slider and exit isolate button"): the ghost slider (2026-11-13, in place of the
// menu's Show others as ghosts: 0 is no ghosts; further right, the other parts show see-through
// farther round the isolated ones, the nearest clearer, ghosts.ts) and Exit isolate. It goes when
// Isolate ends, however it ends (ModelCanvas follows the viewer's `isolated`).
// Placed top right, under the view cube (`underCube`) or in the corner when the view has none; top
// left on phones, narrower (Harel, 2026-12-24).
// `stacked`: in the CAD page's own column at the phone's top left.
export function IsolatePopup({ tools, count, underCube = false, stacked = false }: { tools: SceneTools; count: number; underCube?: boolean; stacked?: boolean }) {
  const [value, setValue] = useState(() => tools.ghosts());
  // The slider, a view put back from the link (#v=) or a new Isolate all move the ghosts.
  useEffect(() => tools.watchGhosts(setValue), [tools]);
  const place = stacked ? "" : `absolute right-3 z-20 max-sm:top-3 max-sm:right-auto max-sm:left-3 ${underCube ? "top-33" : "top-3"}`;
  return (
    <div
      className={`${place} flex w-52 animate-pop flex-col gap-1.5 max-sm:w-40 rounded-md border border-line bg-surface/95 p-2 text-xs shadow-md backdrop-blur`}
      onClick={(e) => e.stopPropagation()}
      role="group"
      aria-label="Isolate"
    >
      <span className="font-semibold text-fg tabular-nums">{count > 1 ? `${count} parts isolated` : "Isolated"}</span>
      <label className="flex items-center gap-2 font-semibold text-muted" title="Show the other parts as see-through ghosts round the isolated ones">
        Ghosts
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(value * 100)}
          onChange={(e) => {
            const s = Number(e.target.value) / 100;
            setValue(s);
            tools.setGhosts(s);
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-accent pointer-coarse:h-9"
          aria-label="Ghosts round the isolated parts"
        />
      </label>
      <button type="button" onClick={() => tools.isolate(null)} className="press rounded-md border border-line-strong bg-surface px-2 py-1 font-semibold text-accent-hover hover:border-accent/50 hover:bg-raised active:scale-[0.98] pointer-coarse:min-h-9">
        Exit isolate
      </button>
    </div>
  );
}
