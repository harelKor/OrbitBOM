"use client";

import { statusText } from "@/config/statuses";
import { Badge } from "@/components/ui/Badge";
import { BumpedName } from "@/components/naming/BumpedName";
import { costHint, exportCost } from "@/config/callCosts";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { memo, useState, useTransition } from "react";
import { getMachine, machineName } from "@/config/machines";
import { countAt, fabCounts, fabStage } from "@/lib/fab";
import { deleteManualPart, unmergeParts } from "@/app/(app)/parts-actions";
import { useCan, usePermissions } from "@/components/shell/ModeContext";
import { computeStatus, displayStatus, partStatusLabel, statusQuantity } from "@/lib/status";
import { AssemblyChips, SparePill } from "./AssemblyTags";

// A spare copy's card wears an amber ring, besides its Spare tag (Harel, 2026-12-13).
const SPARE_RING = "ring-2 ring-amber-400 ring-offset-1 ring-offset-ink";
import { statusTint } from "@/components/ui/statusTint";
import { CheckBadge, CheckIcon } from "@/components/ui/CheckBadge";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { VersionTag } from "@/components/versions/VersionTag";
import { FabChangedTag, fabTagged } from "@/components/versions/FabChanged";
import { hasSticker, printStickers, stickerIds } from "@/components/stickers/StickerHost";
import { hasCloud, isSentBack, MakeAgainCloud } from "@/components/fab/SecondaryNotes";
import { useBom } from "./BomContext";
import { PART_FILE_TYPES } from "@/config/fileTypes";
import { MachineField, MaterialField, NameField, QuantityField, StatusField, TypeBadge, TypeField, currentSlotN, slotsOf, type SaveFn, type Slot } from "./fields";
import { heldForQa } from "./heldForQa";
import { QaGateChip, StageButton, useMoveToQa } from "./MoveToQa";
import { Popover } from "./Popover";
import { ItemName } from "./ItemName";
import { CutName, NAME_BOX } from "@/components/ui/CutName";
import { itemOfPart, ownerPartId, partIds, partPicture, partTitle, type CardPart } from "./types";
import { downloadDrawing } from "@/lib/drawing/download";
import { ChangedDot, DrawingPreview, drawingButtonLabel, OutdatedDot } from "@/components/drawing/DrawingPreview";
import { usePartDetails } from "./PartDetailsHost";
import { CotsCard } from "@/components/cots/CotsCard";
import { CardQa } from "@/components/qa/CardQa";
import { NoteCloud } from "./NoteCloud";
import { notePhotoUrl, PhotoButton } from "./NotePhoto";
import { sentBackNote } from "@/lib/parts/sentBackNote";
import { downloadExport } from "./downloadExport";
import { LinkTag } from "@/components/cots/ShelfPill";
import { CardSuggest } from "./CardSuggest";
import { CollisionTag } from "./Collision";
import { safeAction } from "@/lib/safeAction";
import { InfillTag } from "./InfillTag";
import { partTag } from "@/lib/partTag";
import { MadeCountWindow, useHoldToType } from "@/components/fab/MadeCount";

export { NoteCloud };

const EXPORTABLE = ["STEP", "STL", "PARASOLID", "DXF"] as const; // DXF: a plate laid flat, made in the app
const FLAT = ["DXF_FLAT", "STEP_FLAT"] as const; // only for Onshape sheet metal parts
type ExportFormat = (typeof EXPORTABLE)[number] | (typeof FLAT)[number];

const pill = "rounded-full border border-line-strong bg-raised px-2 py-0.5 text-[0.6875rem] font-medium text-fg-2 max-w-full truncate";

// A click on a card's body opens the part's details, unless it lands on one of its controls.
// A control or a window inside the card (or portalled from it) takes its own clicks; a window the
// card itself sits in (the dashboard's Post Process) doesn't, so its cards still open.
export const isCardBodyClick = (e: React.MouseEvent) => {
  const hit = (e.target as HTMLElement).closest("a, button, input, select, textarea, label, [role=dialog], dialog");
  return !hit || hit.contains(e.currentTarget as Node);
};

// The part card: the Onshape thumbnail is the hero, with quantity, type and the Merged tag on its
// top-left, Download on its top-right (the linked inventory item opens from the details window and
// the List view's row) and
// the version tag on its bottom-right, with Suggest (then ✓ / ✕) beside it on Undefined parts; the status on its
// bottom-left (between − and + on To Fab); below it two dense rows: the name with the count, then the
// material → process pills. Properties only open their editors in Edit mode,
// and a click anywhere else on the card opens the part's details window (3D, notes, drawing,
// inventory). On To Fab the rows are read-only (status, amount, material, machine) and the
// drawing icon sits on the thumbnail's top-left. COTS parts get their own card (CotsCard): bought, not made.
// Memoized: pages hand it the same `save` / `onToggleSelect` every time (useById), so a tap or a
// save redraws the cards it changed, not all of them (speed check, 2026-12-23).
export const PartCard = memo(function PartCard(props: React.ComponentProps<typeof MadePartCard>) {
  // In the Ready for QA box a bought part gets the made card's big check (Harel, 2026-11-20).
  return props.part.classification === "cots" && !props.onCheck ? <CotsCard {...props} /> : <MadePartCard {...props} />;
});

function MadePartCard({
  part,
  save,
  showSystem = false,
  selected,
  onToggleSelect,
  fabCounter = false,
  style,
  onCheck,
  checked = false,
  checkFrom = "Ready for QA",
  checkTo = "In Stock",
  fabStatusEditable = false,
  post,
  thumbBadge,
  statusButton,
  nameNote,
  action: nextStep,
  onStage,
}: {
  part: CardPart;
  save: SaveFn;
  showSystem?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void; // set while a selection mode (Bulk edit, Merge) is on
  fabCounter?: boolean; // To Fab: − / + on the thumbnail's bottom corners count parts made
  style?: React.CSSProperties;
  onCheck?: () => void; // Ready for QA: a big check mark replaces Download and moves the part to In Stock
  checked?: boolean; // Ready for QA: checked off this visit (struck through; a second click undoes it)
  checkFrom?: string; // the status the check takes the part from (To Post Process: Post Processing)
  checkTo?: string; // and the one it moves it to (To Post Process: Ready for QA)
  fabStatusEditable?: boolean; // To Fab, inside a batch: the part's own status can be changed
  // To Post Process: how many are post-processed, with − / + along the thumbnail's bottom; the card
  // drops the type, amount, material and machines.
  post?: { done: number; onChange: (n: number) => void };
  thumbBadge?: React.ReactNode; // To Fab, inside a batch: a control at the very start of the thumbnail's top-left
  statusButton?: React.ReactNode; // Factory Fab: the name, then only this big status button
  nameNote?: string; // Factory Fab (Zivudim): the material, beside the name
  action?: React.ReactNode; // Shop Fab's Work mode: its next step, a big button at the bottom
  onStage?: () => void; // and the window that asks where a finished part goes, in place of "Move to QA?"
}) {
  // Edit: name, type and the manual part menu. Work (any team): status, amount, material, counters.
  const { canManage: edit, canWork: work, canClassify, canReview } = usePermissions();
  const { versions } = useBom();
  const { count, prompt: qaPrompt } = useMoveToQa(part, save, "card", onStage);
  const action = nextStep ?? (onStage && heldForQa(part) ? <StageButton onClick={onStage} /> : undefined);
  const { machines, current, at: working, gate, counted, finished, made, full, takeBack, addOne, setMade } = fabSteps(part, save, count);
  const showCounter = !post && !!current && part.classification !== "cots" && fabStage(part) !== null;
  const at = currentSlotN(part);
  const fabControls = fabCounter && work && !onToggleSelect && part.classification !== "cots" && machines.length > 0;
  // Count by typing: a held "+" or a tap on the footer's "3/24" (audit 2026-12-20 §2.8).
  const [typing, setTyping] = useState(false);
  const typeCount = fabControls && current ? () => setTyping(true) : undefined;
  const holdPlus = useHoldToType(() => setTyping(true), !!typeCount);
  const format = cadFormat(part);
  const sentOn = checked && !!action; // Work: moved on by this member; all dimmed but its status and Undo
  const showDetails = usePartDetails(part, save);
  const openDetails = (e: React.MouseEvent) => {
    if (!onToggleSelect && isCardBodyClick(e)) showDetails();
  };
  const [drawing, setDrawing] = useState(false);
  // A bought part in the Ready for QA box: its inventory item's name and picture.
  const item = itemOfPart(part);
  const picture = partPicture(part);
  const download = !!(format || part.files.length > 0 || part.hasDrawing || hasSticker(part));
  // On a narrow card Download sits on the thumbnail's bottom-right, unless − / + use that corner.
  const bottomDownload = download && !onCheck && !fabControls && !post;
  // A drawing file (uploaded in the details window, or synced from an Onshape drawing tab).
  const drawingFile = part.files.find((f) => f.type === "drawing");
  // The BOM's own cards (not To Fab, To Post Process or Ready for QA) offer Suggest on Undefined parts.
  const suggestable = !onCheck && !fabCounter && !post && !onToggleSelect;
  // Ready for QA (the check without Post Processing's counts): the drawing to check against and
  // only the machines, no material (Harel, 2026-11-08).
  const qa = !!onCheck && !post;
  // Approving QA is CAD's review; Post Processing's check is any team's work (Harel, 2026-11-20).
  const canCheck = qa ? canReview : work;

  // Being made again: why (and on Shop Fab the part's own note), in a cloud over the top left corner (Shop Fab, Factory Fab, 3D Printing).
  // What sits in that corner goes under Download then.
  const cloud = fabCounter ? hasCloud(part) : !!part.qaFail;
  const photo = notePhotoUrl(part);

  return (
    <div id={`part-${part.id}`} data-cloud={cloud ? "" : undefined} data-selected={!!selected} data-part={partIds(part)} style={style ?? statusTint(computeStatus(part))} onClick={openDetails} className={`card-interactive part-card group flex w-full max-w-full min-w-0 scroll-mt-20 cursor-pointer flex-col text-sm target:border-accent target:ring-2 target:ring-accent ${!checked ? "" : action ? DIM_BUT_UNDO : "opacity-60"} ${part.spareOf ? SPARE_RING : ""}`}>
      {checked && !post && <StrikeLine />}
      {onToggleSelect && (
        // While selecting, a click anywhere on the card toggles it.
        <button
          type="button"
          onClick={onToggleSelect}
          aria-pressed={selected}
          aria-label={selected ? `Deselect ${partTitle(part)}` : `Select ${partTitle(part)}`}
          className="absolute inset-0 z-20 flex cursor-pointer items-start justify-end p-2"
        >
          <CheckBadge checked={!!selected} />
        </button>
      )}
      {/* Picking for ＋ Batch: a tap picks, so the part window has its own button (Harel, 2026-12-25). */}
      {onToggleSelect && fabCounter && <OpenPart onOpen={showDetails} className="absolute top-2 left-2 z-30" />}

      {cloud && <MakeAgainCloud part={part} />}
      <div data-undo={sentOn ? "" : undefined} className={`thumb-well thumb-made relative flex aspect-[4/3] items-center justify-center ${sentOn ? DIM_BUT_UNDO : ""}`}>
        {part.isManual && !part.spareOf && !(item && picture) ? (
          <span className="text-xs text-muted">Manual part</span>
        ) : picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
          <img src={picture} alt="" loading="lazy" className="thumb-edge h-full w-full object-contain p-3" />
        ) : (
          <span className="text-xs text-muted">No thumbnail yet</span>
        )}
        {post && checked && (
          // Checked off: a red line from the bottom-left corner to the top-right.
          <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100">
            <line x1="4" y1="96" x2="96" y2="4" stroke="#dc2626" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        <div className={`absolute flex items-center gap-1 ${cloud ? "top-13 right-2" : "top-2 left-2"}`}>
          {thumbBadge}
          {(((fabCounter || post || qa) && (part.hasDrawing || drawingFile)) || part.drawingOutdated || part.drawingChanged) && (
            <button
              type="button"
              onClick={() => setDrawing(true)}
              className="overlay-btn relative"
              aria-label={drawingButtonLabel(part).label}
              title={drawingButtonLabel(part).title}
            >
              <Icon name="drawing" />
              {part.drawingChanged ? <ChangedDot /> : part.drawingOutdated && <OutdatedDot />}
            </button>
          )}
          {!fabCounter && !post && (
            <span className="rounded-full bg-[#111318]/85 px-2 py-0.5 text-[0.6875rem] font-bold text-white tabular-nums">
              {work ? <QuantityField part={part} save={save} /> : `×${part.quantity}`}
            </span>
          )}
          <PictureTags part={part} type={!fabCounter && !post ? (canClassify ? <TypeField part={part} save={save} badge /> : <TypeBadge part={part} />) : null} />
        </div>
        {part.nameCollision && (
          // A line of its own over the picture, so Download never covers it (Harel, 2026-12-23).
          <div className="absolute top-12 left-2 z-10">
            <CollisionTag part={part} />
          </div>
        )}
        <div className="absolute top-2 right-2 flex max-w-[60%] items-start gap-1.5">
          {!onCheck && !fabCounter && !post && <LinkTag part={part} save={save} />}
          {!onCheck && !fabCounter && !post && !statusButton && !onToggleSelect && <CardQa part={part} save={save} />}
          {onCheck && canCheck ? (
            <button
              type="button"
              onClick={onCheck}
              aria-pressed={checked}
              className={`press flex h-14 w-14 items-center justify-center rounded-full border-2 shadow-lg backdrop-blur-md ${
                checked ? "border-emerald-400 bg-surface/90 text-emerald-500 hover:bg-raised" : "border-emerald-400 bg-emerald-500/90 text-white hover:bg-emerald-400"
              }`}
              aria-label={checked ? `Undo: put ${partTitle(part)} back in ${statusText(checkFrom)}` : `Checked: move ${partTitle(part)} to ${statusText(checkTo)}`}
              title={checked ? `Undo: back to ${statusText(checkFrom)}` : `Checked: move to ${statusText(checkTo)}`}
            >
              <CheckIcon className="h-8 w-8" />
            </button>
          ) : (
            <>
              {qa && work && <Badge tone="neutral" solid className="py-1">Waiting for CAD&apos;s QA</Badge>}
              {download && <span className={bottomDownload ? "dl-wide" : "contents"}><DownloadMenu part={part} format={format} onOpenDrawing={() => setDrawing(true)} /></span>}
            </>
          )}
        </div>
        {part.note && !cloud && <NoteCloud note={isSentBack(part) ? sentBackNote(part.note) : part.note} photo={photo && <PhotoButton url={photo} />} raised={!statusButton} />}
        {work && !post && !onCheck && qaPrompt}
        {/* Along the picture's bottom (Harel, 2026-12-27): the status, between − and + where the card
            counts, else beside Suggest, the version tag and a narrow card's Download (globals.css .dl-narrow). */}
        <div data-undo={sentOn ? "" : undefined} className={`absolute inset-x-2 bottom-2 flex items-center justify-between gap-1.5 ${sentOn ? DIM_BUT_UNDO : ""}`}>
          {post && work && (
            <button type="button" onClick={() => post.onChange(post.done - 1)} disabled={post.done === 0} className="overlay-btn count-btn disabled:opacity-30" aria-label="One less post-processed">
              −
            </button>
          )}
          {fabControls && (
            <button type="button" onClick={takeBack} disabled={!counted && !finished} className="overlay-btn count-btn disabled:opacity-30" aria-label="One less made">
              −
            </button>
          )}
          {statusButton ? <span /> : <ThumbStatus>{fabCounter && !(fabStatusEditable && work) ? <StatusPill status={displayStatus(part)} label={partStatusLabel(part)} size="md" /> : <StatusField part={part} save={save} />}</ThumbStatus>}
          {post && work && (
            <button
              type="button"
              onClick={() => post.onChange(post.done + 1)}
              disabled={post.done >= statusQuantity(part)}
              className="overlay-btn count-btn disabled:opacity-30"
              aria-label="One more post-processed"
            >
              +
            </button>
          )}
          {fabControls && (
            <button
              type="button"
              onClick={addOne}
              {...holdPlus}
              disabled={!current}
              className="overlay-btn count-btn hold-area disabled:opacity-30"
              aria-label="One more made"
              title="One more made (hold to type how many)"
            >
              +
            </button>
          )}
          {!fabControls && !post && (versions || bottomDownload || suggestable) && (
            // Undefined parts get Suggest here, which turns into ✓ / ✕ once it suggested something.
            <div className="flex shrink-0 items-center gap-1.5">
              {suggestable && <CardSuggest part={part} />}
              {versions && <VersionTag partId={part.id} tags={versions} manual={part.isManual} />}
              {bottomDownload && <span className="dl-narrow"><DownloadMenu part={part} format={format} onOpenDrawing={() => setDrawing(true)} /></span>}
            </div>
          )}
        </div>
        {fabTagged(part) && (
          // A committed version moved past the state this part was released at, while it is on
          // Shop Fab: BOM and Shop Fab cards alike; a tap opens the warning with Update (Harel,
          // 2026-12-22). Above the status.
          <div className={`pointer-events-none absolute inset-x-0 z-10 flex justify-center ${statusButton ? "bottom-2" : "bottom-12"}`}>
            <FabChangedTag part={part} />
          </div>
        )}
        {drawing && (
          <DrawingPreview
            partId={ownerPartId(part)}
            systemId={part.systemId}
            title={partTitle(part)}
            hasDrawing={!!part.hasDrawing}
            file={drawingFile ?? null}
            onClose={() => setDrawing(false)}
          />
        )}
        {typing && current && (
          <MadeCountWindow made={made} full={full} machine={current.machine ? machineName(current.machine) : null} title={partTitle(part)} onSave={setMade} onClose={() => setTyping(false)} />
        )}
      </div>
      {fabCounter ? (
          <FabFooter part={part} current={working ?? machines.at(-1)} gate={gate} made={made} onType={typeCount} oneLine={!!action} />
      ) : (
        <div className="flex min-w-0 flex-col gap-1.5 px-2.5 py-2">
          <div className="flex min-w-0 items-center gap-1">
            {part.spareOf && <SparePill />}
            <div dir="auto" className={`min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-fg ${checked ? "line-through" : ""}`} title={partTitle(part)}>
              {item ? <ItemName item={item} /> : edit ? <NameField part={part} save={save} bare /> : <BumpedName name={partTitle(part)} to={part.pendingName} />}
              {showSystem && <span translate="no" className="ml-1.5 text-[0.6875rem] font-normal text-subtle">{part.systemName}</span>}
              {nameNote && <span className="ml-1.5 text-[0.6875rem] font-normal text-muted">{nameNote}</span>}
            </div>
            {/* Factory and 3D Printing cards show no material row: the infill still shows (Harel, 2026-12-14). */}
            {statusButton && <InfillTag onshapeMaterial={part.geometry?.onshapeMaterial} material={part.material} />}
            {showCounter && <DoneCounter part={part} save={save} slot={current!} count={count} />}
            {post && (
              <span className="shrink-0 font-mono text-xs font-semibold text-fg tabular-nums" title="Post-processed of the amount">
                {post.done}/{statusQuantity(part)}
              </span>
            )}
            {edit && <EditMenu part={part} />}
          </div>

          {statusButton ?? <div className="flex min-w-0 flex-wrap items-center gap-1 empty:hidden">
            {!post && !qa && (part.material || part.inventoryItemId || work) && <MaterialField part={part} save={save} className={pill} noOpen />}
            {!post && machines.map((slot, i) => (
              <span key={slot.n} className="contents">
                {(!qa || i > 0) && <span className="text-[0.625rem] text-faint">→</span>}
                {/* The process the part is at now is highlighted (Harel, 2026-11-20). */}
                <MachineField part={part} save={save} slot={slot} className={`${pill} ${slot.n === at ? "border-accent/60 bg-accent/10 font-semibold text-accent" : ""}`} />
              </span>
            ))}
            {!post && !qa && <AssemblyChips part={part} />}
          </div>}
        </div>
      )}
      {action && <div data-undo="" className="mt-auto px-2.5 pb-2.5">{action}</div>}
    </div>
  );
}

// A checked-off card's line (across the picture, clear of its status), and what dims all of it but its big button (Undo).
export const StrikeLine = () => <span aria-hidden data-undo="" className="pointer-events-none absolute inset-x-3 top-[28%] z-10 h-0.5 -rotate-6 rounded-full bg-emerald-500" />;
export const DIM_BUT_UNDO = "[&>*:not([data-undo])]:opacity-45";

// A card's status on its picture: cut short, never past the buttons beside it.
export const ThumbStatus = ({ children }: { children: React.ReactNode }) => (
  <span data-undo="" className="flex min-w-0 text-[#111318] [&_*]:min-w-0 [&>button]:pointer-coarse:min-h-9">{children}</span>
);

// To Fab's − / + on a made part: + counts one more at the machine being worked on (the first slot
// whose done counter hasn't reached the quantity) and − takes back the last one counted. When −
// would leave nothing counted, the part goes back to In process if it was finished, else to Released.
// The rules live in fabCounts (src/lib/fab.ts); a finished part with nothing counted is fully made.
// `count` saves the "+" (useMoveToQa asks "Move to QA?" when it finishes the last step before QA).
export function fabSteps(part: CardPart, save: SaveFn, count: SaveFn = save) {
  const c = fabCounts(part);
  const all = slotsOf(part);
  const slot = (k: { n: number } | undefined) => all.find((s) => s.n === k?.n);
  // A bought Process 1 isn't a machine.
  const machines = all.filter((s) => s.machine);
  const takeBack = () => save(c.takeBack);
  const addOne = () => c.addOne && count(c.addOne);
  // Count by typing (audit 2026-12-20 §2.8): the typed number made at the process being worked on,
  // sent as the difference from what the card shows (an `add`, never a total, so a second phone's
  // taps still count). Only while a process takes counts, as "+".
  const full = statusQuantity(part);
  const setMade = (n: number) => {
    if (!c.current) return;
    const d = Math.min(Math.max(n, 0), full) - c.made;
    if (d) (d > 0 ? count : save)(countAt(c.current.n, d));
  };
  // While the next process waits for QA, the part is still at the one before (the one counted).
  const at = c.current ?? (c.gate ? c.counted : undefined);
  return { machines, current: slot(c.current), at: slot(at), gate: c.gate, counted: slot(c.counted), finished: c.finished, made: c.made, full, takeBack, addOne, setMade };
}

export function OpenPart({ onOpen, className = "" }: { onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className={`press min-h-8 rounded-full border border-line-strong bg-surface px-3 text-xs font-bold text-fg shadow-sm hover:border-accent/60 active:scale-[0.98] pointer-coarse:min-h-9 ${className}`}
    >
      Open
    </button>
  );
}

// To Fab's rows: the name with how many are made of the amount, then the material and the machine it's at.
function FabFooter({ part, current, gate, made, onType, oneLine = false }: { part: CardPart; current: Slot | undefined; gate: number | null; made: number; onType?: () => void; oneLine?: boolean }) {
  const { inventory } = useBom();
  const linked = part.inventoryItemId ? inventory.find((i) => i.id === part.inventoryItemId) : undefined;
  const material = linked?.name ?? part.material;
  const machine = current?.machine ? machineName(current.machine) : null;
  return (
    <div className="flex min-w-0 flex-col gap-1.5 px-2.5 py-2">
      {/* The part's name always shows: a pale plate on the pale well can look like an empty card. */}
      <div className="relative flex min-w-0 items-center gap-1">
        {part.spareOf && <SparePill />}
        <CutName className="text-[0.8125rem] font-semibold text-fg" box={NAME_BOX} title={partTitle(part)}>
          <BumpedName name={partTitle(part)} to={part.pendingName} />
        </CutName>
        {onType ? (
          // Tap to type how many are made (audit 2026-12-20 §2.8).
          <button
            type="button"
            onClick={onType}
            className="press -my-1.5 ml-auto flex h-7 min-w-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-ink px-1.5 pointer-coarse:min-w-12 font-mono text-xs font-semibold text-fg tabular-nums hover:border-accent/60 active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:text-sm"
            title={machine ? `Made at ${machine} of the amount: tap to type` : "Made of the amount: tap to type"}
            aria-label="Type how many are made"
          >
            {made}/{statusQuantity(part)}
          </button>
        ) : (
          <span className="ml-auto shrink-0 font-mono text-xs font-semibold text-fg tabular-nums" title={machine ? `Made at ${machine} of the amount` : "Amount"}>
            {made}/{statusQuantity(part)}
          </span>
        )}
      </div>
      {/* Work mode: one line, so every card is the same height; its section already names the machine. */}
      <div className={`flex min-w-0 items-center gap-1 ${oneLine ? "overflow-hidden" : "flex-wrap"}`}>
        {gate && <QaGateChip n={gate} />}
        <span className={`${pill} min-w-0 ${oneLine ? "truncate" : ""}`} title={material ?? "Material"}>
          {material ?? "No material"}
        </span>
        <InfillTag onshapeMaterial={part.geometry?.onshapeMaterial} material={material} />
        {(!oneLine || slotsOf(part).filter((s) => s.machine).length > 1) && <FabProcesses part={part} current={current} />}
      </div>
    </div>
  );
}

// Every process the part goes through, in order, the one it is at now highlighted, so the shop
// sees the second, third... processes too (Harel, 2026-11-20).
export function FabProcesses({ part, current }: { part: CardPart; current: Slot | undefined }) {
  const slots = slotsOf(part).filter((s) => s.machine);
  return slots.map((s, i) => (
    <span key={s.n} className="contents">
      {i > 0 && <span className="text-[0.625rem] text-faint">→</span>}
      <span
        className={`${pill} min-w-0 ${s.n === current?.n ? "border-accent/60 bg-accent/10 font-semibold text-accent" : "text-muted"}`}
        title={`Process ${s.n}${s.n === current?.n ? " (now)" : ""}${s.qa ? ", QA before it" : ""}`}
      >
        {machineName(s.machine!)}
      </span>
    </span>
  ));
}

// The CAD file for the part's first machine that takes one (a sheet metal part's flat pattern
// for a cutting machine), else STEP.
export function cadFormat(part: CardPart): ExportFormat | null {
  if (part.isManual) return null;
  for (const slot of slotsOf(part)) {
    const machine = slot.machine ? getMachine(slot.machine) : undefined;
    if (machine?.sheetFormat && part.geometry?.sheetMetal) return machine.sheetFormat;
    const f = machine?.cadFormat;
    if (f && (EXPORTABLE as readonly string[]).includes(f)) return f as ExportFormat;
  }
  return "STEP";
}

const LABELS: Partial<Record<ExportFormat, string>> = { PARASOLID: "Parasolid", DXF: "Flat DXF", DXF_FLAT: "Flat DXF", STEP_FLAT: "Flat STEP" };
export const label = (f: ExportFormat) => LABELS[f] ?? f;

// Every way to download the part: the CAD exports (the first machine's format on top) and any
// files attached to it.
// `triggerClassName` / `text` / `align`: the part window's yellow Download, top left of its 3D view.
// `onOpenDrawing`: the card's Open drawing at the top of its Drawing list (Harel, 2026-12-17).
export function DownloadMenu({ part, format, triggerClassName = "overlay-btn", text, align = "right", onOpenDrawing }: { part: CardPart; format: ExportFormat | null; triggerClassName?: string; text?: string; align?: "left" | "right"; onOpenDrawing?: () => void }) {
  const canOpen = !!onOpenDrawing && (!!part.hasDrawing || part.files.some((f) => f.type === "drawing"));
  // The plate DXF is offered for laser parts and thin plates; sheet metal has its own flat pattern.
  const plate = format === "DXF" || !!part.geometry?.wallMm;
  const all: ExportFormat[] = part.geometry?.sheetMetal ? [...FLAT, ...EXPORTABLE.filter((f) => f !== "DXF")] : EXPORTABLE.filter((f) => f !== "DXF" || plate);
  const exports = format ? [format, ...all.filter((f) => f !== format)] : [];
  const item = "flex items-center justify-between gap-3 rounded px-2 py-1.5 hover:bg-raised";
  return (
    <Popover align={align} hideCaret triggerClassName={triggerClassName} trigger={<><Icon name="download" className={text ? "h-3.5 w-3.5" : undefined} />{text ? <span>{text}</span> : <span className="sr-only">Download</span>}</>}>
      {(close) => (
        <div className="space-y-0.5 text-sm">
          {exports.length > 0 && <div className="px-2 pb-1 text-[0.6875rem] font-semibold text-subtle">CAD from Onshape</div>}
          {exports.map((f, i) => (
            <a
              key={f}
              href={`/api/parts/${ownerPartId(part)}/export?format=${f}${part.fabView ? "&fab=1" : ""}`}
              onClick={(e) => {
                e.preventDefault();
                close();
                void downloadExport(e.currentTarget.href);
              }}
              className={item}
              {...costHint(exportCost(f))}
            >
              <span className="font-medium text-fg">{label(f)}</span>
              {/* A flat DXF holds only what goes right through: a pocket cut on a laser would be a hole. */}
              {f === "DXF" && part.geometry?.cut?.clearedCm3 ? (
                <span className="text-[0.6875rem] font-semibold text-warn">pockets not in it</span>
              ) : (
                i === 0 && <span className="text-[0.6875rem] text-subtle">for its machine</span>
              )}
            </a>
          ))}
          {(part.hasDrawing || canOpen) && <div className="px-2 pt-2 pb-1 text-[0.6875rem] font-semibold text-subtle">Drawing</div>}
          {canOpen && (
            <button
              type="button"
              onClick={() => {
                close();
                onOpenDrawing?.();
              }}
              className={`${item} w-full text-left`}
            >
              <span className="flex items-center gap-1.5 font-medium text-fg">
                <Icon name="drawing" className="h-3.5 w-3.5" />
                Open drawing
              </span>
            </button>
          )}
          {part.hasDrawing &&
            (["pdf", "png"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  close();
                  downloadDrawing(ownerPartId(part), f).catch((err: Error) => toast(err.message, true));
                }}
                className={`${item} w-full text-left`}
              >
                <span className="font-medium text-fg">{f.toUpperCase()}</span>
              </button>
            ))}
          {hasSticker(part) && (
            // Its sticker with a QR code (Harel, 2026-12-24: in the Download menu).
            <>
              <div className="px-2 pt-2 pb-1 text-[0.6875rem] font-semibold text-subtle">Label printer</div>
              <button
                type="button"
                onClick={() => {
                  close();
                  printStickers({ kind: "part", ids: stickerIds([part]) });
                }}
                className={`${item} w-full text-left`}
                title="Print a sticker with a QR code that says which version the part was made to"
              >
                <span className="flex items-center gap-1.5 font-medium text-fg">
                  <Icon name="printer" className="h-3.5 w-3.5" />
                  Sticker
                </span>
              </button>
            </>
          )}
          {part.files.length > 0 && <div className="px-2 pt-2 pb-1 text-[0.6875rem] font-semibold text-subtle">Attached files</div>}
          {part.files.map((file) => (
            <a key={file.id} href={`/api/files/${file.id}?download=1`} onClick={close} className={item}>
              <span className="min-w-0 truncate text-fg" title={file.filename}>
                {file.filename}
              </span>
              <span className="shrink-0 text-[0.6875rem] text-subtle">{PART_FILE_TYPES.find((t) => t.id === file.type)?.label ?? file.type}</span>
            </a>
          ))}
        </div>
      )}
    </Popover>
  );
}

// How many are done at the current machine, with − / + for any team (it moves the status).
export function DoneCounter({ part, save, slot, count = save }: { part: CardPart; save: SaveFn; slot: Slot; count?: SaveFn }) {
  const work = useCan("work");
  const done = slot.done;
  // One more (or one less) from the saved count, so two phones counting the same part both count.
  // A "+" that finishes the last step before QA asks first (useMoveToQa).
  const step = (d: number) => (d > 0 ? count : save)(countAt(slot.n, d));
  return (
    // The shop's most-tapped control: 24px with a mouse, 36px under a finger (it was ~20×16).
    <span className="ml-auto inline-flex shrink-0 items-center rounded-full border border-line-strong bg-ink text-xs tabular-nums pointer-coarse:text-sm">
      {work && <button type="button" onClick={() => step(-1)} disabled={done === 0} className={COUNT_BTN} aria-label="One less done">
        −
      </button>}
      <span className={`font-semibold text-fg ${work ? "px-0.5" : "px-2 py-0.5"}`} title={`Done at ${slot.machine ? machineName(slot.machine) : "this process"}`}>
        {done}/{statusQuantity(part)}
      </span>
      {work && <button type="button" onClick={() => step(1)} className={COUNT_BTN} aria-label="One more done">
        +
      </button>}
    </span>
  );
}

const COUNT_BTN = "press flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold text-muted hover:bg-raised hover:text-fg active:scale-[0.9] disabled:opacity-30 pointer-coarse:h-9 pointer-coarse:w-9 pointer-coarse:text-base";

// A data check that only warns (audit 2026-11-20): a COTS-typed part that is really made. The other
// one, a part number on two different shapes, is the CollisionTag.
// Tags over a card's picture (Harel, 2026-12-31): what blocks work first, then what needs someone, then
// plain information; at most two shown, the rest behind "+N", so the picture stays a picture.
function PictureTags({ part, type }: { part: CardPart; type: React.ReactNode }) {
  const tags: { key: string; level: number; node: React.ReactNode }[] = [];
  if (part.typeWarning) tags.push({ key: "warn", level: 1, node: <DataBadges part={part} /> });
  if (type && partTag(part) !== "inhouse") tags.push({ key: "type", level: partTag(part) === "undefined" ? 1 : 2, node: type });
  if (part.memberIds) tags.push({ key: "merged", level: 2, node: <MergedBadge part={part} /> });
  tags.sort((a, b) => a.level - b.level);
  const shown = tags.length > 2 ? tags.slice(0, 1) : tags;
  const rest = tags.slice(shown.length);
  return (
    <>
      {shown.map((t) => <span key={t.key} className="contents">{t.node}</span>)}
      {rest.length > 0 && (
        <Popover
          hideCaret
          triggerClassName="rounded-full bg-[#111318]/85 px-2 py-0.5 text-[0.6875rem] leading-none font-bold text-white tabular-nums shadow-sm"
          trigger={<span className="py-0.5" title={`${rest.length} more tags`}>+{rest.length}</span>}
        >
          {() => <div className="flex flex-wrap items-center gap-1.5 p-1">{rest.map((t) => <span key={t.key} className="contents">{t.node}</span>)}</div>}
        </Popover>
      )}
    </>
  );
}

export function DataBadges({ part }: { part: Pick<CardPart, "typeWarning"> }) {
  if (!part.typeWarning) return null;
  return (
    <Badge tone="warn" solid className="shadow-sm" title={part.typeWarning}>
      Type?
    </Badge>
  );
}

// The Merged tag: how many BOM rows the card stands for; a click offers Unmerge.
export function MergedBadge({ part }: { part: CardPart }) {
  const [pending, startTransition] = useTransition();
  if (!part.memberIds) return null;
  const n = part.memberIds.length;
  return (
    <Popover
      hideCaret
      triggerClassName="rounded-full border border-accent/40 bg-surface/95 px-2 py-0.5 text-[0.6875rem] leading-none font-bold text-accent shadow-sm hover:border-accent"
      trigger={
        <span className="py-0.5 tabular-nums" title={`${n} parts merged into one row`}>
          ⧉ Merged · {n}
        </span>
      }
    >
      {(close) => (
        <div className="space-y-2 p-1 text-sm">
          <p className="text-fg-2">
            <span className="font-semibold text-fg tabular-nums">{n} parts</span> are shown as this one row. Unmerging puts each back on its own card, with its own status and counts.
          </p>
          <button
            type="button"
            disabled={pending}
            className="btn w-full justify-center"
            onClick={() =>
              startTransition(async () => {
                const r = await safeAction(() => unmergeParts(part.id));
                if (r.error) toast(r.error, true);
                close();
              })
            }
          >
            {pending ? "Unmerging…" : "Unmerge"}
          </button>
        </div>
      )}
    </Popover>
  );
}

export function EditMenu({ part }: { part: CardPart }) {
  const [, startTransition] = useTransition();
  if (!part.isManual) return null;
  return (
    <Popover align="right" hideCaret triggerClassName="rounded p-0.5 text-subtle hover:text-fg" trigger={<Icon name="more" />}>
      {(close) => (
        <div className="space-y-0.5 text-sm">
          <button
            className="block w-full rounded px-2 py-1.5 text-left text-bad hover:bg-raised pointer-coarse:py-2.5"
            onClick={async () => {
              close();
              if (await askConfirm({ title: `Delete "${partTitle(part)}"?`, body: "It stays in Settings → Recently deleted for 30 days.", confirm: "Delete", danger: true })) startTransition(async () => { const r = await safeAction(() => deleteManualPart(part.id)); if (r.error) toast(r.error, true); });
            }}
          >
            Delete part
          </button>
        </div>
      )}
    </Popover>
  );
}
