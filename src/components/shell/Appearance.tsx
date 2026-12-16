"use client";

import { useEffect, useRef, useState } from "react";
import { ShadeSlider } from "./ShadeSlider";
import { APPEARANCE_KEY as KEY, DEFAULT_HUE, uiScale } from "./boot-scripts";

// Card size and site colour, set from the left menu's Appearance section (it was at the bottom of
// the robots panel until Harel moved it, 2026-12-16) and kept in this browser, so every page
// opens the way the member left it. Both live on <html>: --card-scale sizes the part card
// grids (.card-grid) and list views (.list-stack), and data-hue + --hue turn the accent colours (globals.css).
// Ctrl + mouse wheel (or a trackpad pinch) over a card grid or list moves the card size too, and so does a
// two-finger pinch on a phone; over a table it zooms that table instead (SheetViewport). Shift +
// wheel over cards sets their text size (--card-text, Harel 2026-11-08). Wheel notches glide to
// the new size instead of jumping.

type Prefs = { scale: number; hue: number; text: number };
const DEFAULTS: Prefs = { scale: 1, hue: DEFAULT_HUE, text: 1 };
const MIN_SCALE = 0.3;
const MAX_SCALE = 2.5;
const MIN_TEXT = 0.7;
const MAX_TEXT = 1.8;
const GRIDS = ".card-grid, .category-grid, .list-stack";

// A window (like the workshop map) is open over the cards, or the gesture is inside one: its
// own zoom wins and the cards behind it stay the same size. A dialog opened from a card row
// still sits inside that row in the DOM, so .closest(GRIDS) alone would match it.
const inDialog = (target: EventTarget | null) =>
  !!document.querySelector("dialog[open]") || !!(target as Element | null)?.closest?.("dialog, [role=dialog]");
const clamp = (n: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, n)) * 1000) / 1000;
const clampScale = (n: number) => clamp(n, MIN_SCALE, MAX_SCALE);
const clampText = (n: number) => clamp(n, MIN_TEXT, MAX_TEXT);

// The card sizes at which a whole number of cards exactly fills the row of the grid at `target`
// (or the page's first card grid), from 2 cards a row up. A hair under the exact width, so the last
// card is sure to fit.
function fillScales(target: EventTarget | null): number[] {
  const grid = (target as Element | null)?.closest?.(".card-grid, .category-grid") ?? document.querySelector("main .card-grid, main .category-grid");
  if (!(grid instanceof HTMLElement)) return [];
  const category = grid.classList.contains("category-grid");
  const style = getComputedStyle(grid);
  // × uiScale(): the grids' px sizes shrink on a small PC screen (globals.css).
  const ui = uiScale();
  const base = (category ? 210 : parseFloat(style.getPropertyValue("--card-min")) || 220) * ui;
  const smallest = (category ? 135 : 110) * ui; // the grids' own floors (globals.css)
  const gap = parseFloat(style.columnGap) || 0;
  const total = grid.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
  const out: number[] = [];
  for (let n = 2; n <= 40; n++) {
    const w = (total - (n - 1) * gap) / n - 0.5;
    if (w < smallest) break;
    out.push(w / base);
  }
  return out;
}

// The dead zone (Harel, 2026-11-09): a wheel or pinch that reaches a size where the cards fill the
// row stops there, and only carries on after about 15% more turning, so that full-row size is easy
// to land on and keep. `stuck` is where it's holding and how far it has been pushed since.
const DEAD = Math.log(1.15);
let stuck: { at: number; push: number } | null = null;
function stickyScale(from: number, to: number, target: EventTarget | null): number {
  if (stuck && Math.abs(from - stuck.at) > 1e-3) stuck = null; // moved some other way since
  if (stuck) {
    stuck.push += Math.log(to / from);
    if (Math.abs(stuck.push) < DEAD) return stuck.at;
    const out = stuck.at * Math.exp(stuck.push - Math.sign(stuck.push) * DEAD);
    stuck = null;
    return out;
  }
  // The first fill size passed on the way, nearest where it started.
  const passed = fillScales(target)
    .filter((f) => (to > from ? f > from && f <= to : f < from && f >= to))
    .sort((a, b) => Math.abs(a - from) - Math.abs(b - from))[0];
  if (passed === undefined) return to;
  stuck = { at: passed, push: 0 };
  return passed;
}

// The slider has no push to count: within 4% of a fill size it snaps onto it.
function snapToFill(scale: number): number {
  const near = fillScales(null).find((f) => Math.abs(Math.log(scale / f)) < 0.04);
  return near ?? scale;
}

function apply({ scale, hue, text }: Prefs) {
  const root = document.documentElement;
  root.style.setProperty("--card-scale", String(scale));
  if (text === 1) root.style.removeProperty("--card-text");
  else root.style.setProperty("--card-text", String(text));
  if (hue === DEFAULT_HUE) {
    delete root.dataset.hue;
    root.style.removeProperty("--hue");
  } else {
    root.dataset.hue = "";
    root.style.setProperty("--hue", String(hue));
  }
}

function persist(p: Prefs) {
  apply(p);
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {}
}

export function AppearanceControls({ className = "space-y-3 border-t border-line p-3" }: { className?: string }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  // The prefs as last set, for the wheel listener (state would be stale inside it).
  const latest = useRef(DEFAULTS);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
      if (saved) setPrefs((latest.current = { ...DEFAULTS, ...saved }));
    } catch {}
  }, []);
  // Card size from a gesture: state and storage follow, skipped when nothing moved.
  const setScale = (n: number) => {
    const scale = clampScale(n);
    if (scale === latest.current.scale) return;
    latest.current = { ...latest.current, scale };
    setPrefs(latest.current);
    persist(latest.current);
  };
  const update = (next: Partial<Prefs>) => {
    const p = { ...latest.current, ...next };
    latest.current = p;
    setPrefs(p);
    persist(p);
  };

  // Ctrl + wheel over cards sets the card size, Shift + wheel their text size: a notch is about 8%,
  // a pinch moves smoothly. Each wheel event moves a target and the shown size eases toward it a
  // frame at a time, so a mouse's notches glide instead of jumping. Elsewhere the browser's own
  // zoom (and Shift's sideways scroll) keeps working.
  useEffect(() => {
    const target = { scale: latest.current.scale, text: latest.current.text };
    let frame = 0;
    const glide = () => {
      const p = latest.current;
      const near = (a: number, b: number) => Math.abs(a - b) < 0.002;
      const next = {
        ...p,
        scale: near(p.scale, target.scale) ? target.scale : p.scale + (target.scale - p.scale) * 0.3,
        text: near(p.text, target.text) ? target.text : p.text + (target.text - p.text) * 0.3,
      };
      latest.current = next;
      apply(next);
      if (next.scale === target.scale && next.text === target.text) {
        frame = 0;
        setPrefs(next);
        persist(next);
      } else frame = requestAnimationFrame(glide);
    };
    const onWheel = (e: WheelEvent) => {
      if ((!e.ctrlKey && !e.shiftKey) || inDialog(e.target) || !(e.target as Element | null)?.closest?.(GRIDS)) return;
      e.preventDefault();
      // Shift turns a wheel's turn into a sideways one in some browsers.
      const delta = e.deltaY || e.deltaX;
      const step = Math.max(-0.15, Math.min(0.15, -delta * (e.deltaMode === 1 ? 0.03 : 0.0008)));
      // Start from where the size is headed (or, after a slider move, where it is).
      if (!frame) Object.assign(target, { scale: latest.current.scale, text: latest.current.text });
      if (e.ctrlKey) target.scale = clampScale(stickyScale(target.scale, clampScale(target.scale * (1 + step)), e.target));
      else target.text = clampText(target.text * (1 + step));
      if (!frame) frame = requestAnimationFrame(glide);
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(frame);
    };
  }, []);

  // Two fingers on a card grid (phones): spreading them grows the cards, pinching shrinks them,
  // in step with the fingers, instead of zooming the page.
  useEffect(() => {
    // `last`: the size the fingers asked for on the last move; each move passes on only its change,
    // so the dead zone can hold the size while the fingers keep going.
    let pinch: { dist: number; scale: number; last: number } | null = null;
    const gap = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 2 || inDialog(e.target) || !(e.target as Element | null)?.closest?.(GRIDS)) return;
      e.preventDefault();
      pinch = { dist: gap(e.touches) || 1, scale: latest.current.scale, last: latest.current.scale };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const asked = pinch.scale * (gap(e.touches) / pinch.dist);
      const now = latest.current.scale;
      setScale(stickyScale(now, now * (asked / pinch.last), e.target));
      pinch.last = asked;
    };
    const onEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    window.addEventListener("touchstart", onStart, { passive: false });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  return (
    <div className={className}>
      <label className="block">
        <span className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
          Card size
          <span className="font-mono tabular-nums text-subtle">{Math.round(prefs.scale * 100)}%</span>
        </span>
        <input
          type="range"
          min={MIN_SCALE}
          max={MAX_SCALE}
          step={0.01}
          value={prefs.scale}
          onChange={(e) => update({ scale: snapToFill(Number(e.target.value)) })}
          className="w-full accent-accent"
        />
      </label>
      <label className="block">
        <span className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
          <span title="Shift + wheel over cards">Card text</span>
          <span className="flex items-center gap-2">
            {prefs.text !== 1 && (
              <button type="button" onClick={() => update({ text: 1 })} className="press text-[0.6875rem] font-medium text-subtle hover:text-fg">
                Reset
              </button>
            )}
            <span className="font-mono tabular-nums text-subtle">{Math.round(prefs.text * 100)}%</span>
          </span>
        </span>
        <input
          type="range"
          min={MIN_TEXT}
          max={MAX_TEXT}
          step={0.01}
          value={prefs.text}
          onChange={(e) => update({ text: Number(e.target.value) })}
          className="w-full accent-accent"
        />
      </label>
      <ShadeSlider />
      <label className="block">
        <span className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
          Colour
          {prefs.hue !== DEFAULT_HUE && (
            <button type="button" onClick={() => update({ hue: DEFAULT_HUE })} className="press text-[0.6875rem] font-medium text-subtle hover:text-fg">
              Reset
            </button>
          )}
        </span>
        <input
          type="range"
          min={0}
          max={359}
          value={prefs.hue}
          onChange={(e) => update({ hue: Number(e.target.value) })}
          aria-label="Site colour"
          className="hue-slider w-full"
        />
      </label>
    </div>
  );
}
