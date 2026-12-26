"use client";

import { useEffect, useRef, useState } from "react";

export type Dot = { id: string; n: number; name: string; done: boolean; critical: boolean; draft: boolean };

// A dot a step beside the cards (Harel, 2026-12-26: "a scroller in the side with a dot at each step"):
// hovering says which step it is, a click goes there, the one being read is blue. With a finger: slide
// along the dots, the name shows, and letting go goes there.
export function StepDots({ dots, onGo }: { dots: Dot[]; onGo: (id: string) => void }) {
  const bar = useRef<HTMLElement>(null);
  const [over, setOver] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const ids = dots.map((d) => d.id).join();
  useEffect(() => {
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        // The last card whose top has come up past the upper part of the screen.
        let at = 0;
        ids.split(",").forEach((id, i) => {
          const r = document.getElementById(`step-${id}`)?.getBoundingClientRect();
          if (r && r.top < window.innerHeight * 0.4) at = i;
        });
        setNow(at);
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
    // In the space between the cards and the branches; on a phone, the page's right edge.
    <div className="pointer-events-none absolute inset-y-0 -right-3 z-20 w-5 lg:-right-5">
      <nav
        ref={bar}
        aria-label="Steps"
        className="pointer-events-auto sticky top-[calc(var(--topbar-h)+4.5rem)] flex touch-none flex-col select-none"
        style={{ height: `min(${dots.length * 1.75}rem, 70vh)` }}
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
              className={`rounded-full border-2 transition-transform ${i === now ? "h-3.5 w-3.5 border-accent bg-accent" : `h-2.5 w-2.5 ${d.done ? "border-emerald-500 bg-emerald-500" : d.draft ? "border-amber-500 bg-bg" : d.critical ? "border-rose-500 bg-bg" : "border-muted bg-bg"}`} ${i === over ? "scale-150" : ""}`}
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
