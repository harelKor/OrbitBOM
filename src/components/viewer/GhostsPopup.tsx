"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import type { SceneTools } from "./types";

// Ghosts in the right-click menu of an assembly step (Harel, 2026-12-26): the parts that go in later drawn
// see-through round what is built. The slider is Isolate's; closing it takes the ghosts away.
export function GhostsPopup({ tools }: { tools: SceneTools }) {
  const [value, setValue] = useState<number | null>(null);
  useEffect(() => tools.watchLeftOutGhosts(setValue), [tools]);
  if (value === null) return null;
  return (
    <div
      className="absolute top-3 left-3 z-20 flex w-60 animate-pop items-center gap-2 rounded-md border border-line bg-surface/95 py-1 pr-1 pl-3 text-xs shadow-md backdrop-blur"
      onClick={(e) => e.stopPropagation()}
      role="group"
      aria-label="Ghosts"
    >
      <label className="flex min-w-0 flex-1 items-center gap-2 font-semibold text-fg">
        Ghosts
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(value * 100)}
          onChange={(e) => tools.setLeftOutGhosts(Number(e.target.value) / 100)}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-accent pointer-coarse:h-9"
          aria-label="Ghosts of the parts that go in later"
        />
      </label>
      <button type="button" onClick={() => tools.setLeftOutGhosts(null)} title="Close and take the ghosts away" aria-label="Close" className="press flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted hover:bg-raised hover:text-fg active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9">
        <Icon name="close" className="h-4 w-4" />
      </button>
    </div>
  );
}
