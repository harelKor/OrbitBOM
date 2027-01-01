"use client";

import type { LiveComment } from "@/lib/panel/live";

// A picked part's open comments, in the strip.
export function PartComments({ list, onOpen, onWrite }: { list: LiveComment[]; onOpen: (id: string) => void; onWrite: () => void }) {
  return (
    <div className="space-y-1">
      {list.slice(0, 3).map((c) => (
        <button key={c.id} onClick={() => onOpen(c.id)} className="flex w-full items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-start text-xs hover:bg-line">
          <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />
          <span className="truncate" translate="no" dir="auto">
            {c.body}
          </span>
        </button>
      ))}
      <button onClick={onWrite} className="btn h-8 w-full text-xs active:scale-[0.98]">
        Comment here
      </button>
    </div>
  );
}
