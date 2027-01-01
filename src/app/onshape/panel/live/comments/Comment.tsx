"use client";

import { Badge } from "@/components/ui/Badge";
import type { LiveComment } from "@/lib/panel/live";
import { statusOf } from "@/lib/reviews/status";
import { Close } from "../Close";
import type { StripProps } from "../strip";

// A pin pressed: its comment.
export function Comment({ c, onAll, onClose }: StripProps & { c: LiveComment; onAll: () => void; onClose: () => void }) {
  return (
    <div className="space-y-2 border-b border-line p-3">
      <div className="flex items-center gap-2 text-xs text-muted">
        <b translate="no" className="text-fg-2">
          {c.author ?? "Someone"}
        </b>
        <Badge size="xs">{statusOf(c.state).label}</Badge>
        {c.systemName && (
          <span translate="no" className="truncate">
            {c.systemName}
          </span>
        )}
        <Close onClose={onClose} />
      </div>
      <p translate="no" dir="auto" className="max-h-40 overflow-y-auto break-words whitespace-pre-wrap">
        {c.body}
      </p>
      <button onClick={onAll} className="btn h-8 w-full text-xs active:scale-[0.98]">
        {c.replies ? `${c.replies} ${c.replies === 1 ? "reply" : "replies"} · answer or change its status` : "Answer or change its status"}
      </button>
    </div>
  );
}
