"use client";

import { useEffect } from "react";

// A 3D view the page scrolls past: the mouse wheel keeps scrolling the page over it (the instructions
// are read by scrolling, Harel 2026-12-26) and zooms only once the view was pressed, till the mouse
// leaves it. Ctrl + wheel (a trackpad's pinch) always zooms.
export function usePageScroll(ref: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let held = false;
    const wheel = (e: WheelEvent) => {
      if (!held && !e.ctrlKey) e.stopPropagation(); // caught before the canvas, so the browser scrolls
    };
    const press = () => {
      held = true;
    };
    const leave = () => {
      held = false;
    };
    el.addEventListener("wheel", wheel, { capture: true, passive: true });
    el.addEventListener("pointerdown", press, true);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("wheel", wheel, true);
      el.removeEventListener("pointerdown", press, true);
      el.removeEventListener("pointerleave", leave);
    };
  }, [ref]);
}
