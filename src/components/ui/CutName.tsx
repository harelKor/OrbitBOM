"use client";

import { useEffect, useRef, useState } from "react";

// A card's name on one line. When it's cut with "…", a press opens all of it over the card
// (Harel, 2026-12-30); another press, one anywhere else or Esc closes it. The line itself stays in
// its place, so the card's height never changes. A press on a name that fits is the card's own.
// `lineClass` is only the line's; `box` is how the opened name looks and which way it grows. It fills
// up to the width of what holds the line, which must be `relative`.
export function CutName({ children, className = "", lineClass = "", outer = "", box, style, title }: { children: React.ReactNode; className?: string; lineClass?: string; outer?: string; box: string; style?: React.CSSProperties; title?: string }) {
  const [open, setOpen] = useState(false);
  const line = useRef<HTMLSpanElement>(null);
  const full = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => !full.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <>
      {/* Under a finger the line takes presses a little above and below it too. */}
      <span
        className={`block min-w-0 pointer-coarse:-my-2 pointer-coarse:py-2 ${outer}`}
        onClick={(e) => {
          const l = line.current;
          if (!l || l.scrollWidth <= l.clientWidth) return;
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <span ref={line} dir="auto" className={`block truncate ${lineClass} ${className}`} style={style} title={title}>
          {children}
        </span>
      </span>
      {open && (
        <span
          ref={full}
          dir="auto"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(false);
          }}
          className={`absolute z-20 block w-max cursor-pointer break-words whitespace-normal ${className} ${box}`}
          style={style}
        >
          {children}
        </span>
      )}
    </>
  );
}

// Grows upward over the picture, so what's under the name (a card's buttons) stays in reach.
export const NAME_BOX = "-bottom-1 -left-2 max-w-[calc(100%+1rem)] rounded-lg border border-line-strong bg-surface px-2 py-1 shadow-lg";
