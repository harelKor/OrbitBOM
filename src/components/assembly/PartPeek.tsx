"use client";

import { useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { FindButton } from "@/components/map/FindButton";
import { Icon } from "@/components/ui/Icon";
import { screwSize } from "@/lib/assembly/fastenerSize";
import { stageOf, type Stage } from "@/lib/assembly/partsList";
import { whereText, type Need } from "@/lib/assembly/ready";
import type { AssemblyPart } from "@/lib/data/assembly";
import { Due } from "./ReadyLine";
import { RealScrew, ScreenSizeWindow, useScreenSize } from "./RealScrew";
import { StepRobotButton } from "./RobotCount";

export const STAGE_COLOR: Record<Stage, string> = { 0: "bg-rose-500", 1: "bg-amber-500", 2: "bg-amber-500", 3: "bg-emerald-500", 4: "bg-purple-500" };
const STAGE_TEXT: Record<Stage, string> = { 0: "text-rose-600", 1: "text-amber-600", 2: "text-amber-600", 3: "text-emerald-600", 4: "text-purple-600" };

// Where a part is, in one or two words: all the lists say about it (Harel, 2026-12-26).
export function PartStatus({ need, className = "" }: { need: Need; className?: string }) {
  const stage = stageOf(need);
  return (
    <span className={`flex items-center gap-1.5 text-sm font-semibold ${STAGE_TEXT[stage]} ${className}`}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${STAGE_COLOR[stage]}`} />
      {stage === 4 ? <span>In Robot</span> : stage === 3 ? <span>Here</span> : <span className="block truncate first-letter:uppercase">{whereText(need.where)}</span>}
    </span>
  );
}

// A part pressed in a step's Parts check or in the Parts list: everything the lists leave out, in one
// small window (Harel, 2026-12-26: "so many details at once"). A screw is drawn, at its real size if asked.
export function PartPeek({ part, qty, need, canWork = false, children, onClose }: { part: AssemblyPart; qty: number; need: Need | null; canWork?: boolean; children?: React.ReactNode; onClose: () => void }) {
  const [pxPerMm, setPxPerMm] = useScreenSize();
  const [sizing, setSizing] = useState(false);
  const drawn = !!screwSize(part.name);
  const stock = need?.part.stock;
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        width="w-min min-w-[min(23rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)]"
        title={
          <>
            <span translate="no">{part.name}</span> <span className="font-bold tabular-nums">×{qty}</span>
          </>
        }
      >
        {part.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={part.thumbUrl} alt="" className="mb-3 h-44 w-full rounded-lg bg-white object-contain p-2" />
        ) : (
          !drawn && (
            <span className="mb-3 flex h-28 items-center justify-center rounded-lg bg-white">
              <Icon name="box" className="h-10 w-10 text-slate-400" />
            </span>
          )
        )}
        {drawn && (
          <div className="mb-3">
            <div className="rounded-lg bg-white p-3">
              <RealScrew name={part.name} pxPerMm={pxPerMm} />
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-muted">
              <span>{pxPerMm ? "At its real size" : ""}</span>
              <button type="button" className="press rounded px-1.5 py-1 font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={() => setSizing(true)}>
                {pxPerMm ? "Set real size" : "Show at real size"}
              </button>
            </div>
          </div>
        )}
        <div className="space-y-2">
          {need && (
            <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-raised px-3 py-1.5">
              <PartStatus need={need} />
              {need.short > 0 && (
                <span className="flex flex-wrap gap-x-3 text-sm text-fg-2">
                  <Due due={need.due} />
                  {need.here > 0 && <span>{`${need.here} of ${need.copies} here`}</span>}
                  {need.part.stock.made > 0 && <span>{`${need.part.stock.made} of ${need.part.qty} made`}</span>}
                </span>
              )}
              <span className="flex-1" />
              {stock && !stock.sent && stageOf(need) === 3 && <FindButton placeId={stock.place} />}
              {stageOf(need) === 3 && <StepRobotButton needs={[need]} canWork={canWork} />}
            </div>
          )}
          {part.number && <p className="px-1 font-mono text-xs text-muted">{part.number}</p>}
          {children}
        </div>
        <button
          type="button"
          className="btn mt-4 min-h-10 w-full justify-center"
          onClick={() => {
            onClose();
            void openPartWindow(part.id);
          }}
        >
          Open part
        </button>
      </Dialog>
      {sizing && <ScreenSizeWindow value={pxPerMm} onSave={setPxPerMm} onClose={() => setSizing(false)} />}
    </>
  );
}
