"use client";

import { useEffect, useRef, useState } from "react";

const MIN = 0.5;
const MAX = 6;
const CLOSER = 2.5; // a double tap, and back
type View = { z: number; x: number; y: number }; // zoom, then pan in px from the fitted place

// The drawing sheet fitted whole inside its box (no scrollbars), with wheel zoom toward the
// cursor (0.5× to 6×, no Ctrl needed: Harel, 2026-11-21) and drag to pan: middle mouse or Space + drag always, a plain left drag
// when zoomed in and `leftPan` allows it. On a phone, two fingers pinch to zoom and move to pan
// (the shop reads drawings on phones). A drag that pans doesn't count as a click on the sheet.
// A child that handles its own press (a note being dragged) stops the pointerdown from reaching here.
// `show`: a part of the sheet to come closer to (0..1 of it); null goes back to all of it.
// `controls`: + and − on it, and a double tap comes closer (reading a drawing, Harel 2027-01-01).
type Part = { x0: number; y0: number; x1: number; y1: number };
export function ZoomStage({ aspect, leftPan = true, className = "", show = null, controls = false, children }: { aspect: number; leftPan?: boolean; className?: string; show?: Part | null; controls?: boolean; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ w: number; h: number; W: number; H: number } | null>(null);
  const [view, setView] = useState<View>({ z: 1, x: 0, y: 0 });
  const pan = useRef<{ id: number; sx: number; sy: number; x: number; y: number; moved: boolean } | null>(null);
  const swallowClick = useRef(false);
  const space = useRef(false);
  const [grab, setGrab] = useState(false);
  // Touches on the stage (they reach here in the capture phase, before a note grabs one), and the
  // pinch they make: the view and the two fingers' gap and midpoint when it started.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ view: View; gap: number; mx: number; my: number } | null>(null);
  const tap = useRef<{ x: number; y: number; t: number } | null>(null); // the last quick tap
  const down = useRef<{ x: number; y: number; t: number } | null>(null);

  // Zoom keeping the point under (x, y) of the screen where it is; no point = the middle of the box.
  const zoomBy = (to: (z: number) => number, at?: { x: number; y: number }) => {
    const el = box.current;
    if (!el || !fit) return;
    const r = el.getBoundingClientRect();
    const cx = (at ? at.x - r.left : r.width / 2) - (r.width - fit.w) / 2;
    const cy = (at ? at.y - r.top : r.height / 2) - (r.height - fit.h) / 2;
    setGlide(true);
    setView((v) => {
      const z = Math.min(MAX, Math.max(MIN, to(v.z)));
      const k = z / v.z;
      return z === 1 && to(v.z) === 1 ? { z: 1, x: 0, y: 0 } : { z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
    });
  };
  const closer = (at: { x: number; y: number }) => zoomBy((z) => (z < CLOSER - 0.1 ? CLOSER : 1), at);

  // The biggest sheet that fits the box.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (!width || !height) return;
      const w = Math.min(width, height * aspect);
      setFit({ w, h: w / aspect, W: width, H: height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aspect]);

  // Coming closer to `show`, gliding there; a hand on the sheet takes over from it.
  const [shown, setShown] = useState<{ show: Part | null; fit: typeof fit }>({ show: null, fit: null });
  const [glide, setGlide] = useState(false);
  if (fit && (shown.show !== show || (show && shown.fit !== fit))) {
    setShown({ show, fit });
    setGlide(true);
    const z = show ? Math.min(MAX, Math.max(1, Math.min(fit.W / ((show.x1 - show.x0) * fit.w), fit.H / ((show.y1 - show.y0) * fit.h)))) : 1;
    setView(show ? { z, x: fit.w / 2 - ((show.x0 + show.x1) / 2) * fit.w * z, y: fit.h / 2 - ((show.y0 + show.y1) / 2) * fit.h * z } : { z: 1, x: 0, y: 0 });
  }

  // The wheel (and a trackpad pinch, which arrives as Ctrl + wheel) zooms toward the cursor.
  // Native and not passive, so the page itself doesn't scroll or zoom.
  useEffect(() => {
    const el = box.current;
    if (!el || !fit) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      // The cursor relative to where the unzoomed sheet sits (centred in the box).
      const cx = e.clientX - r.left - (r.width - fit.w) / 2;
      const cy = e.clientY - r.top - (r.height - fit.h) / 2;
      setGlide(false);
      setView((v) => {
        const z = Math.min(MAX, Math.max(MIN, v.z * Math.exp(-e.deltaY * 0.0025)));
        if (z === v.z) return v;
        const k = z / v.z;
        return { z, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [fit]);

  // Space held turns a left drag into a pan.
  useEffect(() => {
    const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName));
    const down = (e: KeyboardEvent) => {
      if (e.code !== "Space" || typing(e.target)) return;
      e.preventDefault();
      space.current = true;
      setGrab(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      space.current = false;
      setGrab(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const zoomed = view.z !== 1 || view.x !== 0 || view.y !== 0;

  const pair = () => {
    const [a, b] = [...touches.current.values()];
    return { gap: Math.hypot(b.x - a.x, b.y - a.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
  };
  function onTouchDown(e: React.PointerEvent) {
    if (e.pointerType !== "touch") return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    down.current = touches.current.size === 1 ? { x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    if (touches.current.size !== 2) return;
    // A second finger: whatever the first one started (a pan, a note being dragged) gives way.
    pan.current = null;
    setGlide(false);
    pinch.current = { view, ...pair() };
    swallowClick.current = true;
    box.current?.setPointerCapture(e.pointerId);
    e.stopPropagation();
  }
  function onTouchMove(e: React.PointerEvent) {
    if (e.pointerType !== "touch" || !touches.current.has(e.pointerId)) return;
    touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const start = pinch.current;
    const el = box.current;
    if (!start || touches.current.size < 2 || !el || !fit) return;
    e.stopPropagation();
    const now = pair();
    const r = el.getBoundingClientRect();
    const toBox = (x: number, y: number): [number, number] => [x - r.left - (r.width - fit.w) / 2, y - r.top - (r.height - fit.h) / 2];
    const [sx, sy] = toBox(start.mx, start.my);
    const [nx, ny] = toBox(now.mx, now.my);
    const z = Math.min(MAX, Math.max(MIN, (start.view.z * now.gap) / start.gap));
    const k = z / start.view.z;
    // The sheet point under the fingers' first midpoint stays under their midpoint now.
    setView({ z, x: nx - (sx - start.view.x) * k, y: ny - (sy - start.view.y) * k });
  }
  function onTouchUp(e: React.PointerEvent) {
    if (e.pointerType !== "touch") return;
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const from = down.current;
    down.current = null;
    if (!controls || e.type !== "pointerup" || !from || e.timeStamp - from.t > 300 || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10 || (e.target as Element).closest("button")) return;
    const last = tap.current;
    if (last && e.timeStamp - last.t < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 30) {
      tap.current = null;
      closer({ x: e.clientX, y: e.clientY });
    } else tap.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }

  function onPointerDown(e: React.PointerEvent) {
    const left = e.button === 0 && (space.current || (leftPan && view.z > 1));
    if (e.button !== 1 && !left) return;
    if (e.button === 1) e.preventDefault(); // no autoscroll
    pan.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: view.x, y: view.y, moved: false };
  }
  function onPointerMove(e: React.PointerEvent) {
    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - p.sx, e.clientY - p.sy];
    if (!p.moved && Math.hypot(dx, dy) < 4) return;
    if (!p.moved) {
      p.moved = true;
      box.current?.setPointerCapture(e.pointerId);
      setGrab(true);
      setGlide(false);
    }
    setView((v) => ({ ...v, x: p.x + dx, y: p.y + dy }));
  }
  function onPointerUp(e: React.PointerEvent) {
    const p = pan.current;
    if (!p || p.id !== e.pointerId) return;
    pan.current = null;
    if (p.moved) swallowClick.current = true;
    setGrab(space.current);
  }

  return (
    <div
      ref={box}
      className={`relative flex touch-none items-center justify-center overflow-hidden ${grab ? "cursor-grabbing [&_*]:!cursor-grabbing" : ""} ${className}`}
      onPointerDownCapture={onTouchDown}
      onPointerMoveCapture={onTouchMove}
      onPointerUpCapture={onTouchUp}
      onPointerCancelCapture={onTouchUp}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onAuxClick={(e) => e.button === 1 && e.preventDefault()}
      onClickCapture={(e) => {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        e.stopPropagation();
      }}
    >
      {fit && (
        <div className={`shrink-0 origin-top-left ${glide ? "transition-transform duration-300 ease-out motion-reduce:transition-none" : ""}`} style={{ width: fit.w, height: fit.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
          {children}
        </div>
      )}
      {controls && (
        <div className="absolute bottom-3 left-3 flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0D111A]/90 text-white shadow-lg">
          {([["Zoom in", "+", 1.5], ["Zoom out", "−", 1 / 1.5]] as const).map(([name, sign, k]) => (
            <button key={name} type="button" aria-label={name} onClick={() => zoomBy((z) => z * k)} className="press flex h-10 w-10 items-center justify-center text-xl font-bold active:scale-[0.98] pointer-coarse:h-11 pointer-coarse:w-11">
              {sign}
            </button>
          ))}
        </div>
      )}
      {/* Not while it came closer by itself: nothing sits on the drawing then (Harel, 2026-12-27). */}
      {zoomed && !(show && glide) && (
        <button
          type="button"
          onClick={() => setView({ z: 1, x: 0, y: 0 })}
          className="press absolute bottom-3 right-3 rounded-full border border-white/10 bg-[#0D111A]/90 px-3 py-1 font-mono text-xs tabular-nums text-white shadow-lg backdrop-blur hover:border-sky-400/40 active:scale-[0.98]"
          title="Fit the whole sheet"
        >
          {Math.round(view.z * 100)}% · Reset
        </button>
      )}
    </div>
  );
}
