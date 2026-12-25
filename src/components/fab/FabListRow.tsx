"use client";

import { useState } from "react";
import { machineName } from "@/config/machines";
import { QaGateChip, useMoveToQa } from "@/components/bom/MoveToQa";
import { useBom } from "@/components/bom/BomContext";
import { cadFormat, DownloadMenu, FabProcesses, fabSteps, OpenPart } from "@/components/bom/PartCard";
import { StatusField, type SaveFn } from "@/components/bom/fields";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { ownerPartId, partIds, partTitle, type CardPart } from "@/components/bom/types";
import { ChangedDot, DrawingPreview, drawingButtonLabel, OutdatedDot } from "@/components/drawing/DrawingPreview";
import { useCan } from "@/components/shell/ModeContext";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { StatusPill } from "@/components/ui/StatusPill";
import { computeStatus, partStatusLabel, statusQuantity } from "@/lib/status";
import { InfillTag } from "@/components/bom/InfillTag";
import { MadeCountWindow, useHoldToType } from "./MadeCount";
import { FabChangedTag } from "@/components/versions/FabChanged";
import { SecondaryNotes } from "./SecondaryNotes";

// Clicks on a row's controls (and in windows they open) don't open the part's window.
const stopAll = {
  onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
  onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation(),
};

const pill = "inline-flex max-w-full min-w-0 items-center truncate rounded-full border border-line-strong bg-ink/60 px-2.5 py-0.5 text-[0.6875rem] font-medium text-fg-2";
const stepBtn = "press flex h-8 w-8 pointer-coarse:h-9 pointer-coarse:w-9 items-center justify-center rounded-full border border-line-strong bg-surface text-lg leading-none font-bold text-fg-2 hover:border-sky-400/40 hover:text-accent active:scale-[0.98] disabled:opacity-30";

// A To Fab part in the List view: the card's controls in one row. The picture (with the red
// Changed tag when the BOM moved past the released version), the name (no system: To Fab doesn't
// need it, Harel 2026-11-04), then the
// status (its own menu inside a batch), the material and the machine it's at, and the drawing. At
// the right end: − made/amount + (or, in To Post Process, − post-processed/amount + and the check
// that moves it on, struck through once checked). `lead` goes first there (the batch's spark).
export function FabPartListRow({
  part,
  save,
  editStatus = false,
  lead,
  post,
  checked = false,
  onCheck,
  checkFrom,
  checkTo,
  selected,
  onToggleSelect,
  style,
}: {
  part: CardPart;
  save: SaveFn;
  editStatus?: boolean;
  lead?: React.ReactNode;
  post?: { done: number; onChange: (n: number) => void };
  checked?: boolean;
  onCheck?: () => void;
  checkFrom?: string;
  checkTo?: string;
  selected?: boolean;
  onToggleSelect?: () => void;
  style?: React.CSSProperties;
}) {
  const work = useCan("work");
  const open = usePartDetails(part, save);
  const { inventory } = useBom();
  const { count, prompt: qaPrompt } = useMoveToQa(part, save, "row");
  const { machines, current, at: working, gate, counted, finished, made, full, takeBack, addOne, setMade } = fabSteps(part, save, count);
  const at = working ?? machines.at(-1);
  const machine = at?.machine ? machineName(at.machine) : null;
  const linked = part.inventoryItemId ? inventory.find((i) => i.id === part.inventoryItemId) : undefined;
  const material = linked?.name ?? part.material;
  const counter = work && part.classification !== "cots" && machines.length > 0 && !post;
  const format = cadFormat(part);
  const drawingFile = part.files.find((f) => f.type === "drawing");
  const [drawing, setDrawing] = useState(false);
  // Count by typing: a held "+" or a tap on "3/24" (audit 2026-12-20 §2.8).
  const [typing, setTyping] = useState(false);
  const holdPlus = useHoldToType(() => setTyping(true), counter && !!current);
  const title = partTitle(part);

  return (
    <div className={`relative min-w-0 ${checked ? "opacity-60" : ""}`}>
      {counter && qaPrompt}
      <ListRow
        id={`part-${part.id}`}
        data-part={partIds(part)}
        style={style}
        picture={part.thumbUrl ?? null}
        placeholder={<span className="px-1 text-center text-[0.625rem] leading-tight text-slate-500">{part.isManual ? "Manual" : "No picture"}</span>}
        title={<span className={checked ? "line-through" : undefined}>{title}</span>}
        pills={
          <span className="contents" {...stopAll}>
            {editStatus && work ? <StatusField part={part} save={save} size="sm" /> : <StatusPill status={computeStatus(part)} label={partStatusLabel(part)} />}
            {!post && <span className={pill} title="Material">{material ?? "No material"}</span>}
            {!post && <InfillTag onshapeMaterial={part.geometry?.onshapeMaterial} material={material} />}
            {!post && <FabProcesses part={part} current={at} />}
            {gate && <QaGateChip n={gate} />}
            <FabChangedTag part={part} size="sm" />
            {(part.hasDrawing || drawingFile) && (
              <button
                type="button"
                onClick={() => setDrawing(true)}
                className="overlay-btn relative h-6 w-6 pointer-coarse:h-9 pointer-coarse:w-9"
                aria-label={drawingButtonLabel(part).label}
                title={drawingButtonLabel(part).title}
              >
                <Icon name="drawing" className="h-3.5 w-3.5" />
                {part.drawingChanged ? <ChangedDot /> : part.drawingOutdated && <OutdatedDot />}
              </button>
            )}
            {(format || part.files.length > 0) && <DownloadMenu part={part} format={format} triggerClassName="overlay-btn h-6 w-6 pointer-coarse:h-9 pointer-coarse:w-9" onOpenDrawing={() => setDrawing(true)} />}
            {onToggleSelect && <OpenPart onOpen={open} />}
          </span>
        }
        actions={
          <span className="flex items-center gap-1.5" {...stopAll}>
            {lead}
            {counter && (
              <>
                <button type="button" onClick={takeBack} disabled={!counted && !finished} className={stepBtn} aria-label="One less made">
                  −
                </button>
                <button
                  type="button"
                  onClick={() => setTyping(true)}
                  disabled={!current}
                  className="press h-8 min-w-12 rounded-full px-1.5 text-center font-mono text-sm font-bold text-fg tabular-nums hover:bg-raised active:scale-[0.98] disabled:opacity-100 pointer-coarse:h-9"
                  title={machine ? `Made at ${machine} of the amount: tap to type` : "Made of the amount"}
                  aria-label="Type how many are made"
                >
                  {made}/{statusQuantity(part)}
                </button>
                <button type="button" onClick={addOne} {...holdPlus} disabled={!current} className={`${stepBtn} hold-area`} aria-label="One more made" title="One more made (hold to type how many)">
                  +
                </button>
                {typing && current && (
                  <MadeCountWindow made={made} full={full} machine={current.machine ? machineName(current.machine) : null} title={title} onSave={setMade} onClose={() => setTyping(false)} />
                )}
              </>
            )}
            {!counter && !post && (
              <span className="font-mono text-sm font-bold text-fg tabular-nums" title="Made of the amount">
                {made}/{statusQuantity(part)}
              </span>
            )}
            {post && work && (
              <>
                <button type="button" onClick={() => post.onChange(post.done - 1)} disabled={post.done === 0} className={stepBtn} aria-label="One less post-processed">
                  −
                </button>
                <span className="min-w-10 text-center font-mono text-sm font-bold text-fg tabular-nums" title="Post-processed of the amount">
                  {post.done}/{statusQuantity(part)}
                </span>
                <button type="button" onClick={() => post.onChange(post.done + 1)} disabled={post.done >= statusQuantity(part)} className={stepBtn} aria-label="One more post-processed">
                  +
                </button>
              </>
            )}
            {onCheck && work && (
              <button
                type="button"
                onClick={onCheck}
                aria-pressed={checked}
                className={`press flex h-10 w-10 items-center justify-center rounded-full border-2 shadow-md active:scale-[0.98] ${
                  checked ? "border-emerald-400 bg-surface text-emerald-500 hover:bg-raised" : "border-emerald-400 bg-emerald-500 text-white hover:bg-emerald-400"
                }`}
                aria-label={checked ? `Undo: put ${title} back in ${checkFrom}` : `Checked: move ${title} to ${checkTo}`}
                title={checked ? `Undo: back to ${checkFrom}` : `Checked: move to ${checkTo}`}
              >
                <CheckIcon className="h-6 w-6" />
              </button>
            )}
            {drawing && (
              <DrawingPreview
                partId={ownerPartId(part)}
                systemId={part.systemId}
                title={title}
                hasDrawing={!!part.hasDrawing}
                file={drawingFile ?? null}
                onClose={() => setDrawing(false)}
              />
            )}
          </span>
        }
        onOpen={open}
        selected={selected}
        onToggleSelect={onToggleSelect}
      />
      {/* A row has no note cloud: the part's own note goes in the box too. */}
      <SecondaryNotes part={part} withNote className="mt-1 mb-1" />
      {checked && (
        // Checked off: a red line from the bottom-left corner to the top-right.
        <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
          <line x1="2" y1="94" x2="98" y2="6" stroke="#dc2626" strokeWidth="3" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
    </div>
  );
}
