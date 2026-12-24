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
// Measuring makes the browser lay the page out there and then. Doing it on every scroll frame and
// every batch of cards cost a phone most of a second on a long page (speed check, 2026-12-23), so
// the cards' places are noted once things have been still this long.
const STILL_MS = 200;

type Box = { x: number; y: number; w: number; h: number };
type Seen = { cols: number; width: number; boxes: Map<Element, Box> };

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
    // Where every card is now, read once the page is still and the browser has nothing to do.
    let still: ReturnType<typeof setTimeout> | undefined;
    let idle = 0;
    const whenIdle = (fn: () => void) => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 500 }) : window.setTimeout(fn, 0));
    const cancelIdle = (id: number) => (window.cancelIdleCallback ? window.cancelIdleCallback(id) : window.clearTimeout(id));
    const note = () => {
      for (const grid of watched) if (grid.isConnected) seen.set(grid, { cols: cols(grid), width: grid.getBoundingClientRect().width, boxes: measure(grid) });
    };
    const noteSoon = () => {
      clearTimeout(still);
      cancelIdle(idle);
      still = setTimeout(() => (idle = whenIdle(note)), STILL_MS);
    };
    const check = (grid: Element) => {
      const before = seen.get(grid);
      const { width } = grid.getBoundingClientRect();
      const now = cols(grid);
      if (!before) {
        seen.set(grid, { cols: now, width, boxes: new Map() });
        return noteSoon();
      }
      // Same columns and width: only rows came or went.
      if (before.cols === now && Math.abs(before.width - width) < 0.5) return noteSoon();
      const boxes = measure(grid);
      seen.set(grid, { cols: now, width, boxes });
      if (before.cols === now) return;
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
    const cards = new MutationObserver(noteSoon);
    const find = () => {
      for (const grid of document.querySelectorAll(GRIDS)) {
        if (watched.has(grid)) continue;
        watched.add(grid);
        // Observing it also reports its first size, which starts noting its cards.
        resize.observe(grid);
        cards.observe(grid, { childList: true });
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
    window.addEventListener(CARD_SCALE_EVENT, onScale);
    window.addEventListener("scroll", noteSoon, { passive: true, capture: true });
    return () => {
      resize.disconnect();
      cards.disconnect();
      page.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(still);
      cancelIdle(idle);
      window.removeEventListener(CARD_SCALE_EVENT, onScale);
      window.removeEventListener("scroll", noteSoon, { capture: true });
    };
  }, []);
  return null;
}
