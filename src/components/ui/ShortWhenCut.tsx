"use client";

import { useLayoutEffect, useRef } from "react";

// A name that shows its short form when there's no room for all of it, and comes back when there is.
// Both are always in the page (so Hebrew mode translates them once); the one not shown keeps its
// size, hidden, so a change in it is noticed too. Measured inside its card, or what holds it.
export function ShortWhenCut({ text, short }: { text: string; short: string }) {
  const full = useRef<HTMLSpanElement>(null);
  const brief = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const f = full.current;
    const b = brief.current;
    if (!f || !b) return;
    const show = (el: HTMLElement, on: boolean) => {
      el.style.position = on ? "" : "absolute";
      el.style.visibility = on ? "" : "hidden";
    };
    const fit = () => {
      show(f, true);
      show(b, false);
      if (f.scrollWidth <= f.clientWidth) return;
      show(f, false);
      show(b, true);
    };
    const watch = new ResizeObserver(fit);
    watch.observe(f);
    const around = f.closest("[data-part]") ?? f.parentElement?.parentElement;
    if (around) watch.observe(around);
    fit();
    return () => watch.disconnect();
  }, [text, short]);
  return (
    <>
      <span ref={full} className="truncate" title={text}>
        {text}
      </span>
      <span ref={brief} title={text} style={{ position: "absolute", visibility: "hidden" }}>
        {short}
      </span>
    </>
  );
}
