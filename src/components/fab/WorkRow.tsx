"use client";

import { useState } from "react";
import { machineName } from "@/config/machines";
import { InfillTag } from "@/components/bom/InfillTag";
import { QaGateChip, useMoveToQa } from "@/components/bom/MoveToQa";
import { cadFormat, DownloadMenu, FabProcesses, fabSteps } from "@/components/bom/PartCard";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { StatusField, type SaveFn } from "@/components/bom/fields";
import { ownerPartId, partIds, partTitle, type CardPart } from "@/components/bom/types";
import { ChangedDot, DrawingPreview, drawingButtonLabel, OutdatedDot } from "@/components/drawing/DrawingPreview";
import { useCan } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { FabChangedTag } from "@/components/versions/FabChanged";
import { statusQuantity } from "@/lib/status";
import { MadeCountWindow, useHoldToType } from "./MadeCount";
import { SecondaryNotes } from "./SecondaryNotes";

const step = "press flex h-10 w-10 items-center justify-center rounded-full border border-line-strong bg-raised text-xl leading-none font-bold text-fg hover:border-accent/60 active:scale-[0.98] disabled:opacity-30";

// A part on a Work card (Harel, 2026-12-25), made for a phone: its whole name, its status, and under
// them its drawing, its downloads and the count. A tap anywhere else opens the part window.
// `material`: a loose part says its own; a batch's card has it on top. `post`: counts the pieces
// post-processed instead. `asks`: its card already offers Move to QA.
export function WorkRow({ part, save, material = false, asks = false, post }: { part: CardPart; save: SaveFn; material?: boolean; asks?: boolean; post?: { done: number; onChange: (n: number) => void } }) {
  const work = useCan("work");
  const open = usePartDetails(part, save);
  const { count, prompt } = useMoveToQa(part, save, "row");
  const { machines, current, at, gate, counted, finished, made, full, takeBack, addOne, setMade } = fabSteps(part, save, count);
  const [drawing, setDrawing] = useState(false);
  const [typing, setTyping] = useState(false);
  const hold = useHoldToType(() => setTyping(true), work && !!current && !post);
  const title = partTitle(part);
  const format = cadFormat(part);
  const file = part.files.find((f) => f.type === "drawing") ?? null;
  const all = statusQuantity(part);
  const shown = post ? post.done : made;
  return (
    <div id={`part-${part.id}`} data-part={partIds(part)} className="relative scroll-mt-28 py-3 first:pt-0 last:pb-0">
      {work && !post && !asks && prompt}
      <button type="button" onClick={open} className="press flex w-full min-w-0 items-center gap-3 text-left active:scale-[0.99]" aria-label={`Open ${title}`}>
        <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white">
          {part.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
            <img src={part.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
          ) : (
            <Icon name="box" className="h-6 w-6 text-slate-400" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span translate="no" dir="auto" className="line-clamp-2 text-base font-bold text-fg wrap-anywhere">
            {title}
          </span>
          {material && <span dir="auto" className="block truncate text-sm text-fg-2">{part.material ?? "No material"}</span>}
        </span>
      </button>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <StatusField part={part} save={save} size="sm" />
        {machines.length > 1 && <FabProcesses part={part} current={at ?? machines.at(-1)} />}
        <InfillTag onshapeMaterial={part.geometry?.onshapeMaterial} material={part.material} />
        {gate && <QaGateChip n={gate} />}
        <FabChangedTag part={part} size="sm" />
      </div>
      <div className="mt-2 flex items-center gap-2">
        {(part.hasDrawing || file) && (
          <button type="button" onClick={() => setDrawing(true)} className="btn relative min-h-10 gap-1.5 px-3 active:scale-[0.98]" aria-label={drawingButtonLabel(part).label} title={drawingButtonLabel(part).title}>
            <Icon name="drawing" className="h-4 w-4" />
            Drawing
            {part.drawingChanged ? <ChangedDot /> : part.drawingOutdated && <OutdatedDot />}
          </button>
        )}
        {(format || part.files.length > 0) && <DownloadMenu part={part} format={format} align="left" triggerClassName="btn min-h-10 min-w-10 justify-center px-2.5" onOpenDrawing={() => setDrawing(true)} />}
        <span className="ml-auto flex items-center gap-1">
          {work && (
            <button type="button" className={step} onClick={post ? () => post.onChange(post.done - 1) : takeBack} disabled={post ? !post.done : !counted && !finished} aria-label={post ? "One less post-processed" : "One less made"}>
              −
            </button>
          )}
          <button
            type="button"
            onClick={() => setTyping(true)}
            disabled={!work || !!post || !current}
            className="press h-10 min-w-12 rounded-full px-1 text-center font-mono text-base font-bold text-fg tabular-nums hover:bg-raised disabled:opacity-100"
            title={post ? "Post-processed of the amount" : "Made of the amount: tap to type"}
            aria-label={post ? undefined : "Type how many are made"}
          >
            {shown}/{all}
          </button>
          {work && (
            <button type="button" className={`${step} hold-area`} onClick={post ? () => post.onChange(post.done + 1) : addOne} {...hold} disabled={post ? post.done >= all : !current} aria-label={post ? "One more post-processed" : "One more made"}>
              +
            </button>
          )}
        </span>
      </div>
      <SecondaryNotes part={part} withNote className="mt-2" />
      {typing && current && <MadeCountWindow made={made} full={full} machine={current.machine ? machineName(current.machine) : null} title={title} onSave={setMade} onClose={() => setTyping(false)} />}
      {drawing && <DrawingPreview partId={ownerPartId(part)} systemId={part.systemId} title={title} hasDrawing={!!part.hasDrawing} file={file} onClose={() => setDrawing(false)} />}
    </div>
  );
}
