"use client";

import { useState, useTransition } from "react";
import { dismissFabUpdate } from "@/app/(app)/versions-actions";
import { partTitle, type CardPart } from "@/components/bom/types";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { fabOutdated, useFabUpdate } from "@/components/versions/FabChanged";
import { fabStage } from "@/lib/fab";
import { safeAction } from "@/lib/safeAction";
import type { FabUpdateNotice } from "@/lib/versions/fabUpdates";

// The top of Shop Fab (Harel, 2026-12-22): the parts a commit changed after they were released,
// each with Update in Shop Fab, and the parts someone updated from outside Shop Fab (a BOM card, a
// part window), saying who and when, each closed with × for this member only.
export function FabUpdates({ parts, notices }: { parts: CardPart[]; notices: FabUpdateNotice[] }) {
  const [closed, setClosed] = useState<string[]>([]);
  const [, start] = useTransition();
  const changed = parts.filter(fabOutdated);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const shown = notices.filter((n) => !closed.includes(n.id) && byId.get(n.partId) && fabStage(byId.get(n.partId)!) !== null);
  if (!changed.length && !shown.length) return null;

  const dismiss = (id: string) => {
    setClosed((c) => [...c, id]);
    start(async () => {
      await safeAction(() => dismissFabUpdate(id));
    });
  };

  return (
    <div className="space-y-2">
      {changed.length > 0 && (
        <div role="alert" className="rounded-xl border-2 border-red-500/70 bg-red-500/10 px-3 py-2.5 text-sm">
          <p className="font-bold text-red-600 dark:text-red-300">
            {changed.length === 1 ? "1 part changed after release" : `${changed.length} parts changed after release`}
          </p>
          <p className="text-[0.8125rem] text-fg-2">Shop Fab still makes the released version until it is updated.</p>
          <ul className="mt-2 divide-y divide-red-500/20">
            {changed.map((p) => (
              <ChangedRow key={p.id} part={p} />
            ))}
          </ul>
        </div>
      )}
      {shown.map((n) => {
        const p = byId.get(n.partId)!;
        return (
          <div key={n.id} role="status" className="flex items-center gap-2 rounded-xl border border-amber-400/70 bg-amber-400/10 px-3 py-2 text-sm">
            <Icon name="history" className="h-4 w-4 shrink-0 text-amber-500" />
            <p className="min-w-0 flex-1">
              <button type="button" className="font-semibold underline-offset-2 hover:underline" onClick={() => scrollToPart(p.id)}>
                <span translate="no">{partTitle(p)}</span>
              </button>{" "}
              <span>{updatedLine(p.fabLock?.label ?? null, n.by)}</span>
              <span className="text-subtle">
                {" · "}
                <LocalTime at={n.at} style="ago" />
              </span>
            </p>
            <button
              type="button"
              onClick={() => dismiss(n.id)}
              aria-label="Dismiss"
              title="Dismiss (only for you)"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-amber-400/20 hover:text-fg active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9"
            >
              <Icon name="close" className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

function ChangedRow({ part }: { part: CardPart }) {
  const { update, pending, can, question } = useFabUpdate(part.id);
  const lock = part.fabLock!;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
      <button type="button" className="min-w-0 truncate font-semibold underline-offset-2 hover:underline" onClick={() => scrollToPart(part.id)}>
        <span translate="no">{partTitle(part)}</span>
      </button>
      {lock.label && lock.bomLabel && <span className="font-mono text-xs text-fg-2 tabular-nums">{`${lock.label} → ${lock.bomLabel}`}</span>}
      {can && (
        <button
          type="button"
          disabled={pending}
          onClick={() => update()}
          className="press ml-auto h-8 rounded-lg bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-60 pointer-coarse:h-9"
          title="Shop Fab takes this part's latest version; its status stays"
        >
          {pending ? "Updating…" : "Update in Shop Fab"}
        </button>
      )}
      {question}
    </li>
  );
}

// One text node, so Hebrew mode finds the whole sentence (config/hebrew.ts patterns).
function updatedLine(label: string | null, by: string | null) {
  if (label) return by ? `was updated to ${label} by ${by}` : `was updated to ${label}`;
  return by ? `was updated by ${by}` : "was updated";
}

// The part's card or row below, brought into view.
function scrollToPart(id: string) {
  document.getElementById(`part-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}
