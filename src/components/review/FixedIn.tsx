"use client";

import { useContext, useState } from "react";
import { setReviewCommentFixedIn } from "@/app/(app)/review-comments-actions";
import type { ReviewComment } from "@/lib/data/cadReview";
import { isActive } from "@/lib/reviews/status";
import { CommentContext, useCommentAction } from "./Comments";

// "Fixed in V12" on a comment: in the comment window it can be changed, in a list it only shows.
export function FixedIn({ c, edit }: { c: ReviewComment; edit: boolean }) {
  const ctx = useContext(CommentContext);
  const { pending, error, run } = useCommentAction();
  const [typing, setTyping] = useState<string | null>(null);
  const may = !!ctx && (ctx.canTick || c.authorId === ctx.me.id);
  const fixed = isActive(c.state) ? null : (c.fixedIn?.name ?? "");
  const save = () => {
    const name = typing?.trim() ?? "";
    setTyping(null);
    if (name !== (c.fixedIn?.name ?? "")) run(() => setReviewCommentFixedIn(c.id, name ? { id: null, name } : null));
  };
  return (
    <>
      {typing !== null ? (
        <input
          autoFocus
          value={typing}
          maxLength={60}
          placeholder="V12"
          aria-label="The CAD version it was fixed in"
          onChange={(e) => setTyping(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setTyping(null);
            }
          }}
          className="input h-7 w-24 text-xs"
        />
      ) : fixed === null ? null : edit && may ? (
        <button type="button" disabled={pending} onClick={() => setTyping(fixed)} className="press rounded-full border border-line px-2 py-0.5 font-semibold text-fg-2 hover:border-accent/60 pointer-coarse:min-h-9" title="Change the CAD version it was fixed in">
          {fixed ? `Fixed in ${fixed}` : "Fixed in…"}
        </button>
      ) : (
        fixed && <span className="font-semibold text-fg-2">{`Fixed in ${fixed}`}</span>
      )}
      {error && <span className="text-bad">{error}</span>}
    </>
  );
}
