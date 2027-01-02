import type { Place } from "@/lib/qa/places";

// What is being read on a sheet, lit over it: its text and its holes. Shared by the QA window and a
// phone's walk through the sizes.
export function PlaceMarks({ place, sheet }: { place: Place; sheet: { w: number; h: number } }) {
  return (
    <svg viewBox={`0 0 ${sheet.w} ${sheet.h}`} className="pointer-events-none absolute inset-0 h-full w-full" fill="#1e40ff" fillOpacity={0.16} stroke="#1e40ff" strokeWidth={0.6}>
      {place.boxes.map((b, i) => (
        <rect key={i} x={b.x0 - 1.5} y={b.y0 - 1.2} width={b.x1 - b.x0 + 3} height={b.y1 - b.y0 + 2.4} rx={1} />
      ))}
      {place.holes.map((h, i) => (
        <circle key={i} cx={h.at[0]} cy={h.at[1]} r={h.r + 1.2} />
      ))}
    </svg>
  );
}
