"use client";

import { useState } from "react";
import { notePhotoUrl, PhotoButton } from "@/components/bom/NotePhoto";
import type { CardPart } from "@/components/bom/types";
import { sentBackNote } from "@/lib/parts/sentBackNote";
import { LocalTime } from "@/components/ui/LocalTime";
import { isSentBackStatus, SECONDARY_PRODUCTION } from "@/lib/fab";
import { computeStatus } from "@/lib/status";

// Parts sent back to be made again, on Shop Fab, Factory Fab and 3D Printing (Harel, 2026-12-22, for
// Secondary Production: "need to appear in shop fab.. with the notes.."; every failed QA since
// 2026-12-24, with how many pieces failed): a red box saying so (red since 2026-12-26), with why: the checker's note first, then the failed QA's lines
// (and the size found) (lib/qa/qa.ts lastQaFails), and on a list row the part's own note too (a card
// shows that as its thought cloud, and this as MakeAgainCloud). A tap opens it out when it's longer than its lines.
export const isSecondary = (part: CardPart) => part.classification !== "cots" && computeStatus(part) === SECONDARY_PRODUCTION;
// Those pages set `qaFail` while a part whose last QA failed is being made again (withQaFails).
export const isSentBack = (part: CardPart) => !!part.qaFail || (part.classification !== "cots" && isSentBackStatus(part));

// The same on a card: a comic-book cloud over its top left corner, a little outside the card, so it
// takes no room of its own and every card is the same height (Harel, 2026-12-25). The part's own note
// is in it too: one cloud, not two (yellow when there's only that). It starts with the note itself, never
// the status again, which the card already says (Harel, 2027-01-02): closed, its first line cut with "…"; a
// tap opens it out. The photos sent with it are small buttons at its end. The card lets it out with
// `data-cloud` (globals.css).
function cloudLines(part: CardPart) {
  const qa = part.qaFail;
  return { qa, own: isSentBack(part) ? sentBackNote(part.note) : (part.note?.trim() ?? ""), photos: [qa?.photo, notePhotoUrl(part)].filter((u): u is string => !!u) };
}
export function hasCloud(part: CardPart): boolean {
  const { qa, own, photos } = cloudLines(part);
  return !!own || !!qa?.note || !!qa?.failed.length || photos.length > 0;
}
export function MakeAgainCloud({ part }: { part: CardPart }) {
  const [open, setOpen] = useState(false);
  if (!hasCloud(part)) return null;
  const { qa, own, photos } = cloudLines(part);
  const ink = `border-[#111318] ${isSentBack(part) ? "bg-red-600 text-white" : "bg-[#fff59d]"}`;
  return (
    <div
      role="note"
      onClick={(e) => {
        e.stopPropagation();
        setOpen((o) => !o);
      }}
      className={`card-overlay absolute -top-2 -left-2 z-30 cursor-pointer text-[#111318] ${open ? "max-w-[96%]" : "max-w-[80%]"}`}
    >
      <div className={`relative flex gap-2 rounded-[1.2rem] ${open ? "items-start" : "items-center"} border-[3px] px-3 py-1.5 text-xs leading-snug font-bold shadow-[3px_4px_0_0_rgba(17,19,24,0.9)] ${ink}`}>
        {open ? (
          <div className="min-w-0 flex-1">
            {qa?.note && (
              <p dir="auto" translate="no" className="break-words whitespace-pre-line">
                {qa.note}
              </p>
            )}
            <FailedLines part={part} mark="" />
            {own && (
              <p dir="auto" translate="no" className="break-words whitespace-pre-line">
                {own}
              </p>
            )}
            {qa && (
              <p className="mt-0.5 font-normal">
                <QaBy qa={qa} />
              </p>
            )}
          </div>
        ) : (
          <p dir="auto" translate="no" className="min-w-0 flex-1 truncate">
            {(qa?.note || qa?.failed[0]?.text || own).split("\n")[0]}
          </p>
        )}
        {photos.map((url) => (
          <PhotoButton key={url} url={url} />
        ))}
      </div>
      {/* The cloud's trailing puffs, towards the part. */}
      <span className={`absolute right-5 -bottom-2.5 h-3 w-3 rounded-full border-[3px] ${ink}`} />
      <span className={`absolute right-3 -bottom-4 h-2 w-2 rounded-full border-2 ${ink}`} />
    </div>
  );
}

// A list row's first words; null when its status already says it.
const headline = (part: CardPart) => (part.qaFail?.pieces ? `${part.qaFail.pieces.failed} of ${part.qaFail.pieces.of} failed` : isSentBackStatus(part) ? null : "Make again");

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
  const { qa, own, photos } = cloudLines(part);
  const note = withNote ? own : null;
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
        {headline(part) && <span>{headline(part)}</span>}
        {qa && (
          <span className="font-normal normal-case text-subtle">
            <QaBy qa={qa} />
          </span>
        )}
        {photos.map((url) => (
          <PhotoButton key={url} url={url} />
        ))}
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
        {empty && !photos.length && <p className="text-muted">No notes were written.</p>}
      </div>
    </div>
  );
}
