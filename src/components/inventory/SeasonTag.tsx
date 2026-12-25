"use client";

import { useState, useTransition } from "react";
import { LAST_SEASON, SEASON, type SeasonYear } from "@/config/season";
import { toggleItemSeasonTag } from "@/app/(app)/inventory/actions";
import { useCan } from "@/components/shell/ModeContext";
import { safeAction } from "@/lib/safeAction";

// The item's season tag: red (still from last season's list) or green (checked for this
// season). A tap flips it at once and saves in the background; a failed save flips it back.
// Without "work" it's a plain label. className sets the pill's size, to match the tags beside it.
export function SeasonTag({ itemId, tag, className = "rounded-full px-2 py-0.5 text-[0.6875rem]" }: { itemId: string; tag: SeasonYear; className?: string }) {
  const work = useCan("work");
  const [shown, setShown] = useState(tag);
  const [seen, setSeen] = useState(tag);
  const [, start] = useTransition();
  if (seen !== tag) {
    setSeen(tag);
    setShown(tag);
  }
  const cls = `${className} font-mono font-semibold text-white tabular-nums shadow-sm ${shown === SEASON ? "bg-emerald-600 hover:bg-emerald-500" : "bg-rose-600 hover:bg-rose-500"}`;
  if (!work) return <span className={cls}>{shown}</span>;
  return (
    <button
      type="button"
      title={shown === SEASON ? `Checked for ${SEASON}. Tap to mark it ${LAST_SEASON}` : `From the ${LAST_SEASON} list. Tap to mark it checked for ${SEASON}`}
      aria-label={`Season ${shown}`}
      onClick={(e) => {
        e.stopPropagation();
        const next: SeasonYear = shown === SEASON ? LAST_SEASON : SEASON;
        setShown(next);
        start(async () => {
          const r = await safeAction(() => toggleItemSeasonTag(itemId, next));
          if (r.error) setShown(shown);
        });
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className={`${cls} press cursor-pointer active:scale-[0.98]`}
    >
      {shown}
    </button>
  );
}
