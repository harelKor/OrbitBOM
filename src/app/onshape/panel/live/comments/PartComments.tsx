"use client";

import { useState } from "react";
import type { LiveComment } from "@/lib/panel/live";

const FEW = 3;

// A picked part's open comments, in the strip.
export function PartComments({ list, onOpen, onWrite }: { list: LiveComment[]; onOpen: (id: string) => void; onWrite: () => void }) {
  const [all, setAll] = useState(false);
  return (
    <div className="space-y-1">
      <div className="max-h-48 space-y-1 overflow-y-auto">
        {(all ? list : list.slice(0, FEW)).map((c) => (
          <button key={c.id} onClick={() => onOpen(c.id)} className="flex w-full items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-start text-xs hover:bg-line">
            <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} />
            <span className="truncate" translate="no" dir="auto">
              {c.body}
            </span>
          </button>
        ))}
      </div>
      {!all && list.length > FEW && (
        <button onClick={() => setAll(true)} className="px-2 text-xs font-semibold text-accent hover:underline">
          {`${list.length - FEW} more`}
        </button>
      )}
      <button onClick={onWrite} className="btn h-8 w-full justify-center text-xs active:scale-[0.98]" title="Alt+M">
        Comment here
      </button>
    </div>
  );
}
