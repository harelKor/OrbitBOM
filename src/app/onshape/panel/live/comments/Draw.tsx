"use client";

import { useRef, useState } from "react";
import type { SnipDraft } from "@/components/review/Snip";
import { SnipPicture } from "@/components/review/Snip";
import { SNIP_COLORS } from "@/lib/reviews/snipStrokes";

const COLORS = SNIP_COLORS.slice(0, 5);
const PEN = 3; // px on screen

// Lines on a picture, in the strip: one pen, a few colours, undo. (The window has the CAD page's whole drawing window,
// which is too big for here.)
export function Draw({ shot, onDone }: { shot: SnipDraft; onDone: (strokes: SnipDraft["strokes"]) => void }) {
  const [lines, setLines] = useState(shot.strokes);
  const [color, setColor] = useState<string>(COLORS[0]);
  const [now, setNow] = useState<SnipDraft["strokes"][number] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const at = (e: React.PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * shot.w) / r.width, y: ((e.clientY - r.top) * shot.h) / r.height, px: shot.w / r.width };
  };
  return (
    <div className="space-y-2">
      <div
        ref={box}
        className="cursor-crosshair touch-none"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const { x, y, px } = at(e);
          setNow({ c: color, s: Math.max(1, Math.round(PEN * px)), p: [x, y] });
        }}
        onPointerMove={(e) => {
          if (!now) return;
          const { x, y, px } = at(e);
          if (Math.hypot(x - now.p[now.p.length - 2], y - now.p[now.p.length - 1]) > 1.5 * px) setNow({ ...now, p: [...now.p, x, y] });
        }}
        onPointerUp={() => {
          if (now) setLines([...lines, now]);
          setNow(null);
        }}
      >
        <SnipPicture src={shot.dataUrl} w={shot.w} h={shot.h} strokes={now ? [...lines, now] : lines} className="pointer-events-none" />
      </div>
      <div className="flex items-center gap-1.5">
        {COLORS.map((c) => (
          <button key={c} type="button" onClick={() => setColor(c)} aria-label="Pen colour" aria-pressed={c === color} className={`size-6 rounded-full border-2 ${c === color ? "border-accent ring-2 ring-accent/40" : "border-line"}`} style={{ background: c }} />
        ))}
        <button type="button" onClick={() => setLines(lines.slice(0, -1))} disabled={!lines.length} className="btn ms-auto h-8 px-2.5 text-xs active:scale-[0.98] disabled:opacity-60">
          Undo
        </button>
        <button type="button" onClick={() => onDone(lines)} className="btn-primary h-8 px-3 text-xs active:scale-[0.98]">
          Done
        </button>
      </div>
    </div>
  );
}
