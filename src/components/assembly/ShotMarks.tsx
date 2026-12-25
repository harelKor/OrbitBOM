"use client";

import type { Marks } from "@/lib/assembly/guide";
import { LABEL_PX } from "@/components/viewer/shots";

const HEBREW = /[\u0590-\u05ff]/;

// A picture's labels, each with a line to its point, and the dashed way its parts go in.
// `onDrag`: the editor, where a tag is dragged to where it reads best.
export function ShotMarks({ marks, w, h, onDrag }: { marks: Marks; w: number; h: number; onDrag?: (n: number, dx: number, dy: number) => void }) {
  if (!w || !h) return null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="pointer-events-none absolute inset-0 z-[5] h-full w-full" aria-hidden>
      {marks.arrows.map(({ points }, i) => {
        const [a, b] = points.slice(-2);
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [x, y] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        const base = [b[0] - x * 13, b[1] - y * 13];
        return (
          <g key={i}>
            <polyline points={points.map((p) => p.map((n) => n.toFixed(1)).join()).join(" ")} fill="none" stroke="white" strokeWidth="5" strokeOpacity="0.7" />
            <polyline points={points.map((p) => p.map((n) => n.toFixed(1)).join()).join(" ")} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" strokeDasharray="7 5" />
            <path d={`M${b} L${base[0] - y * 7},${base[1] + x * 7} L${base[0] + y * 7},${base[1] - x * 7}Z`} fill="var(--color-accent)" stroke="white" strokeOpacity="0.7" />
          </g>
        );
      })}
      {marks.labels.map((l, i) => (
        <g
          key={i}
          className={onDrag && "pointer-events-auto cursor-move touch-none"}
          onPointerDown={onDrag && ((e) => e.currentTarget.setPointerCapture(e.pointerId))}
          onPointerMove={onDrag && ((e) => e.currentTarget.hasPointerCapture(e.pointerId) && onDrag(l.n, e.movementX, e.movementY))}
        >
          <line x1={l.bx + l.bw / 2} y1={l.by + l.bh / 2} x2={l.x} y2={l.y} stroke="var(--color-accent)" strokeWidth="2" />
          <circle cx={l.x} cy={l.y} r="4.5" fill="white" stroke="var(--color-accent)" strokeWidth="2.5" />
          <rect x={l.bx} y={l.by} width={l.bw} height={l.bh} rx="6" fill="var(--color-accent)" />
          <text x={l.bx + l.bw / 2} y={l.by + l.bh / 2 + LABEL_PX * 0.34} textAnchor="middle" direction={HEBREW.test(l.text) ? "rtl" : "ltr"} fill="white" fontSize={LABEL_PX} fontWeight="600">
            {l.text}
          </text>
        </g>
      ))}
    </svg>
  );
}
