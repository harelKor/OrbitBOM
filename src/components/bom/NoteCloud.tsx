"use client";

import { useRef, useState } from "react";

// The part's note as a comic-book thought cloud over the thumbnail, in bold on yellow so it is hard
// to miss; the part's (or inventory item's) details window edits it. One line, cut with "…"; a press
// opens all of it and another closes it (Harel, 2026-12-27). A press on a note that fits its line
// is the card's own.
// `photo`: the button of the photo sent with it (NotePhoto.tsx).
export function NoteCloud({ note, photo, raised = false }: { note: string; photo?: React.ReactNode; raised?: boolean }) {
  const [open, setOpen] = useState(false);
  const text = useRef<HTMLSpanElement>(null);
  return (
    <div className={`pointer-events-none absolute top-2 left-3 flex max-w-[80%] flex-col justify-end ${raised ? "bottom-14" : "bottom-4"} ${open ? "z-10" : ""}`}>
      <div
        role="note"
        onClick={(e) => {
          const t = text.current;
          if (!open && t && t.scrollWidth <= t.clientWidth && !note.trim().includes("\n")) return;
          e.preventDefault();
          e.stopPropagation();
          setOpen(!open);
        }}
        className="pointer-events-auto relative flex min-h-0 cursor-pointer gap-2 rounded-[1.6rem] border-[3px] border-[#111318] bg-[#fff59d] px-3.5 py-1.5 text-sm leading-snug font-bold text-[#111318] shadow-[3px_4px_0_0_rgba(17,19,24,0.9)]"
      >
        <span ref={text} dir="auto" translate="no" className={`min-w-0 ${open ? "overflow-y-auto break-words whitespace-pre-line" : "truncate"}`}>
          {note}
        </span>
        {photo}
      </div>
      {/* The cloud's trailing puffs. */}
      <span className="absolute -bottom-2.5 left-5 h-3 w-3 rounded-full border-[3px] border-[#111318] bg-[#fff59d]" />
      <span className="absolute -bottom-4 left-2 h-2 w-2 rounded-full border-2 border-[#111318] bg-[#fff59d]" />
    </div>
  );
}
