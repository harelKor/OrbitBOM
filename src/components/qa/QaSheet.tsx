"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { partPicture, type CardPart } from "@/components/bom/types";
import { FileView } from "@/components/drawing/DrawingPreview";
import { ZoomStage } from "@/components/drawing/ZoomStage";
import { drawingFromResponse, fetchDrawing, type DrawingResponse } from "@/lib/drawing/download";
import { drawingSvg } from "@/lib/drawing/svg";
import { placeOf } from "@/lib/qa/places";
import type { QaLine } from "@/lib/qa/checklist";
import type { PartQa } from "@/lib/qa/qa";

// A part's drawing as a QA reads it (Harel, 2026-12-27): what the checklist checks is bold and
// coloured on the sheet itself, and nothing sits on top of it. The line pressed lights up its text
// and its holes, and on a small stage the sheet comes closer to them.

// Narrower than this the whole sheet is too small to read.
const SMALL = 620;

export function QaSheet({
  part,
  sourceId,
  title,
  drawing: has,
  lines,
  states,
  picked,
  onPick,
  onNotice,
}: {
  part: CardPart;
  sourceId: string; // whose drawing it is: a spare copy's part
  title: string;
  drawing: PartQa["drawing"];
  lines: QaLine[];
  states: Record<string, boolean | undefined>;
  picked: string | null;
  onPick: (key: string | null) => void;
  onNotice: (text: string | null) => void;
}) {
  const [data, setData] = useState<DrawingResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    if (!has.app) return;
    let live = true;
    fetchDrawing(sourceId)
      .then((d) => {
        if (!live) return;
        setData(d);
        // The shop made the part from this drawing; the checker should know when it isn't the part any more.
        onNotice(d.outdated && !d.oldViews ? "The part changed in Onshape since this drawing was made, so it may be out of date." : null);
      })
      .catch((e: Error) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [sourceId, has.app, onNotice]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSmall(el.clientWidth < SMALL));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const drawing = useMemo(() => (data ? drawingFromResponse(data) : null), [data]);
  // Which line each checked text belongs to (the first, when two are about the same one).
  const owner = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lines) for (const id of l.place ?? []) if (!m.has(id)) m.set(id, l.key);
    return m;
  }, [lines]);
  const svg = useMemo(() => (drawing ? drawingSvg(drawing, { checked: new Set(owner.keys()) }) : null), [drawing, owner]);
  // Coloured in place: the sheet isn't drawn again for every answer.
  useEffect(() => {
    for (const el of sheet.current?.querySelectorAll<SVGGElement>("[data-qa]") ?? []) {
      const state = states[owner.get(el.dataset.qa!) ?? ""];
      if (state === undefined) delete el.dataset.state;
      else el.dataset.state = state ? "pass" : "fail";
    }
  });

  const place = useMemo(() => (drawing && picked ? placeOf(drawing, lines.find((l) => l.key === picked)?.place) : null), [drawing, picked, lines]);
  const show = useMemo(() => {
    if (!small || !place || !drawing) return null;
    const { w, h } = drawing.sheet;
    return { x0: place.near.x0 / w, y0: place.near.y0 / h, x1: place.near.x1 / w, y1: place.near.y1 / h };
  }, [small, place, drawing]);

  let body: React.ReactNode;
  if (error) body = <p className="m-auto p-4 text-sm text-rose-700 dark:text-rose-300">{error}</p>;
  else if (has.app)
    body =
      svg && drawing ? (
        <ZoomStage aspect={drawing.sheet.w / drawing.sheet.h} show={show} className="h-full">
          <div
            className="relative h-full w-full select-none"
            onClick={(e) => {
              const id = (e.target as Element).closest<SVGGElement>("[data-qa]")?.dataset.qa;
              onPick((id && owner.get(id)) || null);
            }}
          >
            <div ref={sheet} role="img" aria-label={`Drawing of ${title}`} className="h-full w-full [&>svg]:block [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
            {place && (
              <svg viewBox={`0 0 ${drawing.sheet.w} ${drawing.sheet.h}`} className="pointer-events-none absolute inset-0 h-full w-full" fill="#1e40ff" fillOpacity={0.16} stroke="#1e40ff" strokeWidth={0.6}>
                {place.boxes.map((b, i) => (
                  <rect key={i} x={b.x0 - 1.5} y={b.y0 - 1.2} width={b.x1 - b.x0 + 3} height={b.y1 - b.y0 + 2.4} rx={1} />
                ))}
                {place.holes.map((h, i) => (
                  <circle key={i} cx={h.at[0]} cy={h.at[1]} r={h.r + 1.2} />
                ))}
              </svg>
            )}
          </div>
        </ZoomStage>
      ) : (
        <div className="skeleton h-full w-full" />
      );
  else if (has.file) body = <FileView file={has.file} title={title} fill />;
  else {
    const picture = partPicture(part);
    // eslint-disable-next-line @next/next/no-img-element -- a short-lived R2 link
    body = picture ? <img src={picture} alt={title} className="mx-auto h-full object-contain" /> : null;
    if (!body) return null;
  }
  return (
    <div ref={box} className="aspect-[297/210] max-h-[42dvh] w-full shrink-0 overflow-hidden border-b border-line bg-white sm:aspect-auto sm:max-h-none sm:min-w-0 sm:flex-1 sm:border-r sm:border-b-0">
      {body}
    </div>
  );
}
