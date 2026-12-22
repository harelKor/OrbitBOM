"use client";

import { useEffect } from "react";

// Card grids fill their row (globals.css .card-grid / .category-grid), so the number of columns
// changes in steps: when the page gets wider or narrower (a side panel or the left menu closing)
// or the card size moves. Without this the cards would jump to their new places; with it each card
// on screen glides there from where it was, size and all, the way photo grids do (Harel,
// 2026-12-20: "much smoother and continuous"). Nothing moves for people who ask for less motion.
// Mounted once in the root layout; it finds grids as pages draw them.

export const CARD_SCALE_EVENT = "orbit:card-scale";
const GRIDS = ".card-grid, .category-grid";
const MS = 220;

type Box = { x: number; y: number; w: number; h: number };
type Seen = { cols: number; boxes: Map<Element, Box> };

export function GridGlide() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const seen = new WeakMap<Element, Seen>();
    const watched = new Set<Element>();

    const cols = (grid: Element) => getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length;
    // Each card's place inside its grid (not the page), so scrolling doesn't count as a move. Only
    // cards near the screen: a long list's far cards neither glide nor cost a measure.
    const measure = (grid: Element): Map<Element, Box> => {
      const g = grid.getBoundingClientRect();
      const out = new Map<Element, Box>();
      const top = -window.innerHeight;
      const bottom = 2 * window.innerHeight;
      for (const c of grid.children) {
        const r = c.getBoundingClientRect();
        if (r.bottom < top || r.top > bottom || !r.width) continue;
        out.set(c, { x: r.left - g.left, y: r.top - g.top, w: r.width, h: r.height });
      }
      return out;
    };
    const check = (grid: Element) => {
      const now = cols(grid);
      const before = seen.get(grid);
      const boxes = measure(grid);
      seen.set(grid, { cols: now, boxes });
      if (!before || before.cols === now) return;
      for (const [card, to] of boxes) {
        const from = before.boxes.get(card);
        if (!from || !(card instanceof HTMLElement)) continue;
        const [dx, dy, sx, sy] = [from.x - to.x, from.y - to.y, from.w / to.w, from.h / to.h];
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(sx - 1) < 0.01) continue;
        card.animate(
          [
            { transformOrigin: "0 0", transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
            { transformOrigin: "0 0", transform: "none" },
          ],
          { duration: MS, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
        );
      }
    };

    // Size changes of the grid itself (the page got wider or narrower, rows came or went).
    const resize = new ResizeObserver((entries) => entries.forEach((e) => check(e.target)));
    // Cards added or removed (filters, more cards drawn): just note where everything is now.
    const cards = new MutationObserver((records) => {
      for (const grid of new Set(records.map((r) => r.target as Element))) seen.set(grid, { cols: cols(grid), boxes: measure(grid) });
    });
    const find = () => {
      for (const grid of document.querySelectorAll(GRIDS)) {
        if (watched.has(grid)) continue;
        watched.add(grid);
        resize.observe(grid);
        cards.observe(grid, { childList: true });
        seen.set(grid, { cols: cols(grid), boxes: measure(grid) });
      }
      for (const grid of watched) if (!grid.isConnected) {
        watched.delete(grid);
        resize.unobserve(grid);
      }
    };
    // New pages draw new grids: looked for once a frame at most.
    let frame = 0;
    const page = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), find()));
    });
    page.observe(document.body, { childList: true, subtree: true });
    find();
    // The card size moved (Appearance.tsx): every grid's columns may have changed. A scroll changes
    // which cards are near the screen, so their places are noted afresh.
    const onScale = () => watched.forEach(check);
    let scrollFrame = 0;
    const onScroll = () => {
      if (!scrollFrame) scrollFrame = requestAnimationFrame(() => ((scrollFrame = 0), watched.forEach((g) => seen.set(g, { cols: cols(g), boxes: measure(g) }))));
    };
    window.addEventListener(CARD_SCALE_EVENT, onScale);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      resize.disconnect();
      cards.disconnect();
      page.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      window.removeEventListener(CARD_SCALE_EVENT, onScale);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, []);
  return null;
}
