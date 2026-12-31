"use client";

import { useState } from "react";
import type { CardPart } from "@/components/bom/types";
import { LocalTime } from "@/components/ui/LocalTime";
import { SECONDARY_PRODUCTION } from "@/lib/fab";
import { computeStatus } from "@/lib/status";

// Parts sent back to be made again, on Shop Fab, Factory Fab and 3D Printing (Harel, 2026-12-22, for
// Secondary Production: "need to appear in shop fab.. with the notes.."; every failed QA since
// 2026-12-24, with how many pieces failed): a red box saying so (red since 2026-12-26), with why: the checker's note first, then the failed QA's lines
// (and the size found) (lib/qa/qa.ts lastQaFails), and on a list row the part's own note too (a card
// shows that as its thought cloud, and this as MakeAgainCloud). A tap opens it out when it's longer than its lines.
export const isSecondary = (part: CardPart) => part.classification !== "cots" && computeStatus(part) === SECONDARY_PRODUCTION;
// Those pages set `qaFail` while a part whose last QA failed is being made again (withQaFails).
export const isSentBack = (part: CardPart) => !!part.qaFail || isSecondary(part);

// The same on a card: a comic-book cloud over its top left corner, a little outside the card, so it
// takes no room of its own and every card is the same height (Harel, 2026-12-25). The part's own note
// is in it too: one cloud, not two (yellow when there's only that). Closed it says only what the part
// is back for, not even the start of the notes, and a note alone is one line cut with "…" (Harel, 2026-12-27); a tap opens it out.
// The card lets it out with `data-cloud` (globals.css).
export function MakeAgainCloud({ part }: { part: CardPart }) {
  const [open, setOpen] = useState(false);
  const again = isSentBack(part);
  const own = part.note?.trim();
  if (!again && !own) return null;
  const qa = part.qaFail;
  const ink = `border-[#111318] ${again ? "bg-red-600 text-white" : "bg-[#fff59d]"}`;
  return (
    <div
      role="note"
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      className={`card-overlay absolute -top-2 -left-2 z-30 cursor-pointer text-[#111318] ${open ? "max-w-[96%]" : "max-w-[80%]"}`}
    >
      <div className={`relative rounded-[1.2rem] border-[3px] px-3 py-1.5 text-xs leading-snug font-bold shadow-[3px_4px_0_0_rgba(17,19,24,0.9)] ${ink}`}>
        {again && (
          <p className={`text-[0.6875rem] leading-tight font-extrabold uppercase ${open ? "" : "truncate"}`}>
            {isSecondary(part) ? "Secondary production" : "Reproduction"}
            {qa?.photo && !open && <PhotoMark />}
          </p>
        )}
        {(open || !again) && <div>
          {qa?.note && (
            <p dir="auto" translate="no" className="break-words whitespace-pre-line">
              {qa.note}
            </p>
          )}
          <FailedLines part={part} mark="" />
          {own && (
            <p dir="auto" translate="no" className={open ? "break-words whitespace-pre-line" : "truncate"}>
              {own}
            </p>
          )}
          {again && !own && !qa?.note && !qa?.failed.length && !qa?.photo && <p>No notes were written.</p>}
        </div>}
        {open && qa?.photo && <FailPhoto url={qa.photo} />}
        {open && qa && (
          <p className="mt-0.5 font-normal">
            <QaBy qa={qa} />
          </p>
        )}
      </div>
      {/* The cloud's trailing puffs, towards the part. */}
      <span className={`absolute right-5 -bottom-2.5 h-3 w-3 rounded-full border-[3px] ${ink}`} />
      <span className={`absolute right-3 -bottom-4 h-2 w-2 rounded-full border-2 ${ink}`} />
    </div>
  );
}

// The checker's photo of what failed (Harel, 2026-12-31): shown once the note is opened (it never
// changes a card's height), a tap opens it full size.
const PhotoMark = () => (
  <span aria-label="Photo" title="Photo" className="ml-1 normal-case">
    📷
  </span>
);
function FailPhoto({ url }: { url: string }) {
  return (
    <a href={url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="mt-1 block w-fit" aria-label="Open the photo">
      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived R2 link */}
      <img src={url} alt="" loading="lazy" className="h-28 max-w-full rounded-md border border-[#111318]/40 object-cover" />
    </a>
  );
}

const headline = (part: CardPart) => (part.qaFail?.pieces ? `${part.qaFail.pieces.failed} of ${part.qaFail.pieces.of} failed` : isSecondary(part) ? "Secondary production" : "Make again");

function QaBy({ qa }: { qa: NonNullable<CardPart["qaFail"]> }) {
  return (
    <>
      <span>{qa.by ? `QA failed by ${qa.by}` : "QA failed"}</span>
      {" · "}
      <LocalTime at={qa.at} style="ago" />
    </>
  );
}

function FailedLines({ part, mark = "text-bad" }: { part: CardPart; mark?: string }) {
  return part.qaFail?.failed.map((f, i) => (
    <p key={i}>
      <span className={mark}>✗ </span>
      <span translate="no">{f.text}</span>
      {f.value && (
        <>
          {" · "}
          <span>{f.nominal ? `found ${f.value}, should be ${f.nominal}` : `found ${f.value}`}</span>
        </>
      )}
    </p>
  ));
}

export function SecondaryNotes({ part, withNote = false, startOpen = false, className = "" }: { part: CardPart; withNote?: boolean; startOpen?: boolean; className?: string }) {
  const [open, setOpen] = useState(startOpen);
  if (!isSentBack(part)) return null;
  const qa = part.qaFail;
  const note = withNote ? part.note?.trim() : null;
  const empty = !qa?.failed.length && !qa?.note && !part.note?.trim();
  return (
    <div
      role="note"
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      className={`cursor-pointer rounded-lg border border-red-500/60 bg-red-500/10 px-2 py-1.5 text-[0.75rem] leading-snug text-fg ${className}`}
    >
      <p className="flex flex-wrap items-center gap-x-1.5 font-bold text-bad uppercase">
        <span>
          {headline(part)}
          {qa?.photo && !open && <PhotoMark />}
        </span>
        {qa && (
          <span className="font-normal normal-case text-subtle">
            <QaBy qa={qa} />
          </span>
        )}
      </p>
      <div className={open ? "" : "line-clamp-4"}>
        {qa?.note && (
          <p dir="auto" translate="no" className="whitespace-pre-line font-semibold">
            {qa.note}
          </p>
        )}
        <FailedLines part={part} />
        {note && (
          <p dir="auto" translate="no" className="whitespace-pre-line">
            {note}
          </p>
        )}
        {empty && !qa?.photo && <p className="text-muted">No notes were written.</p>}
      </div>
      {open && qa?.photo && <FailPhoto url={qa.photo} />}
    </div>
  );
}
