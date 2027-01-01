"use client";

import { useEffect, useState } from "react";
import { setReviewCommentStatus } from "@/app/(app)/review-comments-actions";
import { CommentText } from "@/components/review/CommentText";
import type { ModelKind } from "@/db/schema";
import type { ReviewComment } from "@/lib/data/cadReview";
import { isActive } from "@/lib/reviews/status";
import { safeAction } from "@/lib/safeAction";

// "2 comments on parts you changed. Fixed?" in Update CAD's Commit window (Harel, 2027-01-01): a press sends one To check,
// for a mentor. Update BOM's has its own list, ticked off with the version it makes.
export function CadCommitComments({ robotId, model, keys }: { robotId: string; model: ModelKind; keys: string[] }) {
  const [all, setAll] = useState<ReviewComment[]>([]);
  const [fixed, setFixed] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    fetch(`/api/robots/${robotId}/comments`, { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ comments?: ReviewComment[] }>) : null))
      .then((d) => on && setAll(d?.comments ?? []))
      .catch(() => {}); // only a reminder: the commit doesn't wait for it
    return () => {
      on = false;
    };
  }, [robotId]);
  const changed = new Set(keys);
  const list = all.filter((c) => c.model === model && isActive(c.state) && ((!!c.partKey && changed.has(c.partKey)) || !!c.anchors?.some((a) => changed.has(a.key))));
  if (!list.length) return null;
  const fix = async (id: string) => {
    setBusy(id);
    setError(null);
    const r = await safeAction(() => setReviewCommentStatus(id, "to_check"));
    setBusy(null);
    if (r.error) return setError(r.error);
    setFixed((f) => new Set(f).add(id));
  };
  return (
    <div className="panel space-y-2 px-3 py-2 text-sm">
      <p className="font-semibold">{list.length === 1 ? "1 comment on a part you changed. Fixed?" : `${list.length} comments on parts you changed. Fixed?`}</p>
      <ul className="max-h-48 space-y-1.5 overflow-y-auto">
        {list.map((c) => (
          <li key={c.id} className="flex items-start gap-2">
            <span className="min-w-0 flex-1">
              <span dir="auto" className={`line-clamp-3 break-words ${fixed.has(c.id) ? "text-muted line-through" : ""}`}>
                <CommentText c={c} short />
              </span>
              <span translate="no" className="block text-xs text-subtle">
                {[c.partName, c.author].filter(Boolean).join(" · ")}
              </span>
            </span>
            {fixed.has(c.id) ? (
              <span className="shrink-0 text-xs font-semibold text-ok">To check</span>
            ) : (
              <button type="button" disabled={busy !== null} onClick={() => void fix(c.id)} className="btn h-8 shrink-0 px-2.5 text-xs active:scale-[0.98] disabled:opacity-60" title="Goes To check, for a mentor">
                {busy === c.id ? "Saving…" : "Fixed"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="text-xs text-bad">{error}</p>}
    </div>
  );
}
