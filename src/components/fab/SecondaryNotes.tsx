"use client";

import { useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { LocalTime } from "@/components/ui/LocalTime";
import { SECONDARY_PRODUCTION } from "@/lib/fab";
import { computeStatus } from "@/lib/status";

// Parts sent back to be made again, on Shop Fab, Factory Fab and 3D Printing (Harel, 2026-12-22, for
// Secondary Production: "need to appear in shop fab.. with the notes.."; every failed QA since
// 2026-12-24, with how many pieces failed): an orange box saying so, with why: the checker's note first, then the failed QA's lines
// (and the size found) (lib/qa/qa.ts lastQaFails), and on a list row the part's own note too (a card
// shows that as its thought cloud). A tap opens it out when it's longer than its lines.
export const isSecondary = (part: CardPart) => part.classification !== "cots" && computeStatus(part) === SECONDARY_PRODUCTION;
// Those pages set `qaFail` while a part whose last QA failed is being made again (withQaFails).
export const isSentBack = (part: CardPart) => !!part.qaFail || isSecondary(part);

export function SecondaryNotes({ part, withNote = false, className = "" }: { part: CardPart; withNote?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  if (!isSentBack(part)) return null;
  const qa = part.qaFail;
  const note = withNote ? part.note?.trim() : null;
  const pieces = qa?.pieces;
  const empty = !qa?.failed.length && !qa?.note && !part.note?.trim();
  return (
    <div
      role="note"
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      className={`cursor-pointer rounded-lg border border-orange-500/60 bg-orange-500/10 px-2 py-1.5 text-[0.75rem] leading-snug text-fg ${className}`}
    >
      <p className="flex flex-wrap items-center gap-x-1.5 font-bold text-orange-600 uppercase dark:text-orange-300">
        <span>{pieces ? `${pieces.failed} of ${pieces.of} failed` : isSecondary(part) ? "Secondary production" : "Make again"}</span>
        {qa && (
          <span className="font-normal normal-case text-subtle">
            <span>{qa.by ? `QA failed by ${qa.by}` : "QA failed"}</span>
            {" · "}
            <LocalTime at={qa.at} style="ago" />
          </span>
        )}
      </p>
      <div className={open ? "" : "line-clamp-4"}>
        {qa?.note && (
          <p dir="auto" translate="no" className="whitespace-pre-line font-semibold">
            {qa.note}
          </p>
        )}
        {qa?.failed.map((f, i) => (
          <p key={i}>
            <span className="text-rose-500">✗ </span>
            <span translate="no">{f.text}</span>
            {f.value && (
              <>
                {" · "}
                <span>{f.nominal ? `found ${f.value}, should be ${f.nominal}` : `found ${f.value}`}</span>
              </>
            )}
          </p>
        ))}
        {note && (
          <p dir="auto" translate="no" className="whitespace-pre-line">
            {note}
          </p>
        )}
        {empty && <p className="text-muted">No notes were written.</p>}
      </div>
    </div>
  );
}
