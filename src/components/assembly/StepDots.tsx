"use client";

import { useEffect, useRef, useState } from "react";

export type Dot = { id: string; n: number; name: string; done: boolean; draft: boolean };

// A dot a step at the side of the page (Harel, 2026-12-26: "a scroller in the side with a dot at each step"):
// hovering says which step it is, a click goes there, the one being read is blue. With a finger: slide
// along the dots, the name shows, and letting go goes there.
// `reading`: the step the reader's 3D is on (Reader.tsx); without it, the first card still on the screen.
export function StepDots({ dots, onGo, reading }: { dots: Dot[]; onGo: (id: string) => void; reading?: string | null }) {
  const bar = useRef<HTMLElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const [seen, setNow] = useState(0);
  const now = reading === undefined ? seen : dots.findIndex((d) => d.id === reading);
  const ids = dots.map((d) => d.id).join();
  useEffect(() => {
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // The first card not yet gone up under the page's top bar.
        const tops = ids.split(",").map((id) => document.getElementById(`step-${id}`)?.getBoundingClientRect());
        const at = tops.findIndex((r) => r && r.bottom > 150);
        setNow(at < 0 ? tops.length - 1 : at);
      });
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
    };
  }, [ids]);
  const at = (y: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.min(dots.length - 1, Math.max(0, Math.floor(((y - r.top) / r.height) * dots.length)));
  };
  const shown = over !== null ? dots[over] : null;
  if (dots.length < 2) return null;
  return (
    // The right edge of the screen, past the branches (Harel, 2026-12-26).
    // In the reader on a phone, beside what is read: the 3D is over it.
    <div className={`pointer-events-none fixed bottom-0 right-0 z-20 flex w-5 items-center lg:top-0 lg:right-1.5 lg:w-6 ${reading === undefined ? "top-0" : "top-[54dvh]"}`}>
      <nav
        ref={bar}
        aria-label="Steps"
        className="pointer-events-auto relative flex w-full touch-none flex-col select-none"
        style={{ height: `min(${dots.length * 1.75}rem, 70vh)`, maxHeight: "94%" }}
        onPointerDown={(e) => setOver(at(e.clientY))}
        onPointerMove={(e) => setOver(at(e.clientY))}
        onPointerUp={(e) => {
          if (e.pointerType === "mouse") return; // its click does it
          onGo(dots[at(e.clientY)].id);
          setOver(null);
        }}
        onPointerCancel={() => setOver(null)}
        onPointerLeave={() => setOver(null)}
      >
        <span className="absolute inset-y-2 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-muted/40" />
        {dots.map((d, i) => (
          <button
            key={d.id}
            type="button"
            aria-label={`${d.n}. ${d.name}`}
            aria-current={i === now ? "step" : undefined}
            onClick={(e) => (e.nativeEvent as PointerEvent).pointerType !== "touch" && onGo(d.id)}
            onFocus={(e) => e.currentTarget.matches(":focus-visible") && setOver(i)}
            onBlur={() => setOver(null)}
            className="relative flex min-h-0 w-full flex-1 cursor-pointer items-center justify-center outline-none"
          >
            <span
              className={`rounded-full border-2 transition-transform ${i === now ? "h-3.5 w-3.5 border-accent bg-accent" : `h-2.5 w-2.5 ${d.done ? "border-emerald-500 bg-emerald-500" : d.draft ? "border-amber-500 bg-bg" : "border-muted bg-bg"}`} ${i === over ? "scale-150" : ""}`}
            />
          </button>
        ))}
        {shown && over !== null && (
          <span className="pointer-events-none absolute right-6 flex max-w-64 -translate-y-1/2 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-1.5 text-sm font-semibold whitespace-nowrap shadow-md" style={{ top: `${((over + 0.5) / dots.length) * 100}%` }}>
            <span className="tabular-nums">{shown.n}.</span>
            <span translate="no" dir="auto" className="min-w-0 truncate">{shown.name}</span>
          </span>
        )}
      </nav>
    </div>
  );
}
