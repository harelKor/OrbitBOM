"use client";

import { shortDay } from "@/lib/dates";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal, flushSync } from "react-dom";
import { Dialog } from "@/components/Dialog";
import { deleteManualPart } from "@/app/(app)/parts-actions";
import type { inventoryPicker } from "@/app/(app)/inventory/actions";
import { approveParts, rejectParts, suggestPart, type PartReviewState } from "@/app/(app)/robots/[robotId]/review/actions";
import { read } from "@/lib/reads";
import { PartIssues } from "@/components/issues/PartIssues";
import { PartModel, PartStage, type StageView } from "@/components/dashboard/PartStage";
import { LazyDrawingEditor as DrawingEditor } from "@/components/drawing/LazyDrawingEditor";
import { DrawingPreview } from "@/components/drawing/DrawingPreview";
import { syncOnshapeDrawings } from "@/components/drawing/syncOnshape";
import { AddBox } from "@/components/inventory/AddBox";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { useCan, useManage, usePermissions } from "@/components/shell/ModeContext";
import { PartStory } from "./PartStory";
import { useHelpTopic } from "@/components/tutorials/helpTopic";
import { RESET_SPECS } from "@/components/shell/mode";
import { formatPrice, useCurrency } from "@/components/cots/currency";
import { ShelfPill } from "@/components/cots/ShelfPill";
import { Icon, type IconName } from "@/components/ui/Icon";
import { SuggestIcon } from "@/components/ui/SuggestIcon";
import { usePhone } from "@/components/ui/usePhone";
import { computeStatus, isDone, qaNext } from "@/lib/status";
import { QaChecklist } from "@/components/qa/QaChecklist";
import { inRobotOf, neededInRobot } from "@/lib/assembly/inRobot";
import { FabricateSpare, SparePill, TakenTag, useSparesShort } from "./AssemblyTags";
import { SystemDrawerButton } from "@/components/map/SystemDrawerButton";
import { getMachine } from "@/config/machines";
import { FabVersionBadge, PartVersionsButton } from "@/components/versions/PartVersionsWindow";
import { FabChangedBox, fabTagged } from "@/components/versions/FabChanged";
import { cotsTotal, siteOf } from "@/lib/cots";
import { fabStage } from "@/lib/fab";
import { useBom } from "./BomContext";
import { InputEditor, Popover } from "./Popover";
import { upload } from "./FilesField";
import { AddProcessField, MachineField, MaterialField, NameField, QaNeededField, QuantityField, StatusField, TypeField, currentSlotN, machineSlotsShown, type SaveFn } from "./fields";
import { processMachines } from "@/lib/status";
import { DownloadMenu, MergedBadge, cadFormat } from "./PartCard";
import { ItemName } from "./ItemName";
import { itemOfPart, ownerPartId, partPicture, partTitle, type CardPart } from "./types";
import { hasSticker } from "@/components/stickers/StickerHost";
import { formatReviewValue } from "./reviewFormat";
import { GoToButton } from "@/components/ui/GoToButton";
import { ProductName } from "@/components/ui/ProductName";
import { askConfirm } from "@/components/ui/useConfirm";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { RenameInOnshape } from "@/components/naming/RenameInOnshape";
import { BumpedName } from "@/components/naming/BumpedName";

type Stage = StageView | "thumb";

// Everything about one part in a roomy window, opened by a click anywhere on its card. On the
// left the live 3D part (Locate in robot on it; a manual part has only its picture); on the right its properties,
// its inventory link and the notes under it. Its
// fields edit by the member's mode (fields.tsx): any team sets status, material and machines, the
// CAD Team makes drawings, and Edit mode does the rest (name, type, deleting a manual part).

export function PartDetails({ part, save, onClose }: { part: CardPart; save: SaveFn; onClose: () => void }) {
  // The top bar's "?" explains the part window while it's open.
  useHelpTopic("part");
  const edit = useManage();
  const canDraw = useCan("draw");
  // Reset setup (beside the name; in ⋮ on a phone): admins in Edit and the CAD Team (Harel, 2026-11-02).
  const canReset = useCan("classify");
  const { robotId } = useBom();
  const [stage, setStage] = useState<Stage>(part.isManual ? "thumb" : "part");
  // The 3D preview, big in a window of its own (a click on the small one).
  const [big, setBig] = useState(false);
  const [, startTransition] = useTransition();
  const cots = part.classification === "cots";
  const format = cadFormat(part);
  const title = partTitle(part);
  const item = itemOfPart(part);
  const picture = partPicture(part);
  // Where the part lives: its system page (the COTS lists' parts carry their robot themselves).
  const placeRobot = robotId ?? (part as CardPart & { robotId?: string | null }).robotId ?? null;
  const place = placeRobot && part.systemId ? `/robots/${placeRobot}/systems/${part.systemId}` : null;
  const canLocate = !part.isManual && !!robotId && !!part.modelKey;
  // Open flatten on the 3D preview: parts bent on a Bending machine (Harel, 2026-11-17).
  const bent = !part.isManual && !cots && processMachines(part).some((id) => getMachine(id)?.kind === "bending");
  const overlay = "btn h-7 gap-1.5 bg-surface/95 px-2 text-xs shadow-sm sm:h-8 sm:px-3 pointer-coarse:h-9";
  const phone = usePhone();
  // Downloads, top left of the 3D view in the notes' yellow so it's seen (Harel, 2026-12-17).
  const download =
    format || part.files.length > 0 || part.hasDrawing || hasSticker(part) ? (
      <DownloadMenu
        part={part}
        format={format}
        align="left"
        triggerClassName="btn h-7 gap-1.5 border-2 border-amber-400/70 bg-amber-50 px-2 text-xs font-semibold text-amber-700 shadow-sm hover:border-amber-500 hover:bg-amber-100 sm:h-8 sm:px-3 pointer-coarse:h-9 dark:bg-amber-400/15 dark:text-amber-300 dark:hover:bg-amber-400/25"
        text="Download"
      />
    ) : null;
  const suggest = useSuggest(part, !part.memberIds);
  const was = (field: string) => suggest.was[field];
  // The drawing's buttons: one Drawing menu on a computer, in the ⋮ menu on a phone (Harel, 2026-12-17).
  const drawingFile = part.files.some((f) => f.type === "drawing");
  const hasDrawingTools = !cots && (canDraw || !!part.hasDrawing || drawingFile);
  const drawingTools = hasDrawingTools ? (
    <>
      <ViewDrawingButton part={part} />
      {canDraw && !part.isManual && <DrawingAction partId={ownerPartId(part)} hasDrawing={!!part.hasDrawing} />}
      {canDraw && !part.isManual && part.systemId && <FindDrawingButton part={part} />}
      {canDraw && <DrawingFileButton part={part} />}
    </>
  ) : null;
  const versions = !part.isManual && !cots ? <PartVersionsButton partId={part.id} lock={part.fabLock} released={fabStage(part) !== null} /> : null;
  // The part in Onshape at the version the BOM is linked to, not the workspace (Harel, 2026-11-19).
  const onshape =
    !part.isManual && part.onshape ? (
      <a href={part.onshape} target="_blank" rel="noopener noreferrer" className="btn h-8 text-xs active:scale-[0.98]" title="Open this part in Onshape at the BOM's version">
        <Icon name="link" className="h-3.5 w-3.5" />
        Onshape
      </a>
    ) : null;
  const drawer = !cots ? <SystemDrawerButton systemId={part.systemId} status={computeStatus(part)} className={`${overlay} text-accent`} /> : null;
  // Back to a blank setup, asked first (the CAD Team and admins in Edit).
  const resetSetup = async () => {
    if (await askConfirm({ title: `Reset "${title}"?`, body: "Its type, status, material, machines, inventory link and counts go back to blank.", confirm: "Reset", danger: true })) save(RESET_SPECS);
  };
  // The robot beside the system (My Parts' system names already carry it).
  const where = part.robotName && !part.systemName.includes("›") ? `${part.robotName} › ${part.systemName}` : part.systemName;

  return (
    <Dialog
      open
      onClose={onClose}
      title={
        <span className="inline-flex min-w-0 max-w-full items-center gap-2 align-middle">
          {/* The name lives here only (Harel, 2026-12-17); Edit mode renames it from here. */}
          {item ? (
            // A bought part is its inventory item: renamed there, not here (Harel, 2026-12-27).
            <ItemName item={item} className="font-semibold" />
          ) : canDraw ? (
            <NameField part={part} save={save} bare />
          ) : part.pendingName ? (
            // A suggested new name waits for ✓ / ✕ (Robot A's letter bump, plan/part-naming.md).
            <span className="min-w-0 font-semibold">
              <BumpedName name={title} to={part.pendingName} full />
            </span>
          ) : (
            <ProductName name={title} url={part.cotsLinks?.[0]?.url} />
          )}
          {/* Lights up when the name here isn't in Onshape yet; never runs by itself (Harel, 2026-12-19). */}
          <RenameInOnshape parts={[part]} />
          {canReset && !phone && (
            // Not a ✕ beside the window's own ✕: a reset icon with a question first, so a tap meant
            // to close the window can't wipe the part's setup.
            <button
              type="button"
              onClick={resetSetup}
              title="Reset part configuration to defaults"
              aria-label="Reset part configuration to defaults"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors duration-150 hover:bg-rose-500/10 hover:text-rose-500 active:scale-[0.98]"
            >
              <Icon name="undo" className="h-4 w-4" />
            </button>
          )}
          {/* Beside the name at the top: takes you to the part on its system page (Harel, 2026-11-04). */}
          {place && <GoToButton href={place} partId={part.id} label="Go to this part in its system" onGo={onClose} />}
          {part.fabLock && !cots && <FabVersionBadge lock={part.fabLock} />}
          {/* Robot A's spares (Harel, 2026-12-13): a spare copy's tag, or the part's own "needs spares". */}
          {part.spareOf && <SparePill />}
          {!part.spareOf && part.spareQty > 0 && (
            <span className="shrink-0 rounded-full bg-amber-400/20 px-2 py-0.5 text-xs font-semibold text-amber-600 tabular-nums">
              Needs {part.spareQty} spare{part.spareQty === 1 ? "" : "s"}
            </span>
          )}
        </span>
      }
      actions={
        phone ? (
          // On a phone everything folds into ⋮, so the part's name isn't cut (Harel, 2026-12-17).
          <MoreMenu>
            {versions}
            {onshape}
            {suggest.suggestButton}
            <QaButton part={part} />
            {drawingTools}
            {drawer}
            {canReset && (
              <button type="button" className="btn h-8 gap-1.5 text-xs text-rose-500" onClick={resetSetup}>
                <Icon name="undo" className="h-3.5 w-3.5" />
                Reset setup
              </button>
            )}
          </MoreMenu>
        ) : (
          <>
            {versions}
            {onshape}
            {suggest.suggestButton}
            {/* QA checklist at the bottom of the Drawing menu (Harel, 2026-12-19); on its own when
                the part has no Drawing menu (COTS). */}
            {drawingTools ? (
              <MoreMenu
                label={
                  <>
                    <Icon name="drawing" className="h-3.5 w-3.5" />
                    Drawing
                  </>
                }
              >
                {drawingTools}
                <QaButton part={part} />
              </MoreMenu>
            ) : (
              <QaButton part={part} />
            )}
            {drawer}
          </>
        )
      }
      compact
      width="w-[min(74rem,calc(100vw-2rem))]">
        {/* Outside the small preview, so its pointer cursor doesn't carry into the window. */}
        {big && stage !== "thumb" && (
          <PartStage
            partId={ownerPartId(part)}
            robotId={robotId ?? null}
            modelKey={part.modelKey}
            name={title}
            view={stage}
            onView={setStage}
            flat={bent}
            onClose={() => {
              setBig(false);
              // Locate has no button on a phone's small view, so it goes back to the part.
              if (phone && stage === "locate") setStage("part");
            }}
          />
        )}
        {/* Changed by a commit after release while still on Shop Fab: hard to miss, with Update (Harel, 2026-12-22). */}
        {!cots && <FabChangedBox part={part} />}
        <div className={`grid gap-3 sm:gap-5 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] ${!cots && fabTagged(part) ? "mt-3" : ""}`}>
          <div className="space-y-2 sm:space-y-3">
            <div className={`relative h-36 overflow-hidden rounded-xl sm:h-auto sm:aspect-[4/3] ${stage === "thumb" ? "border border-line" : "stage-frame stage-glow"}`}>
              {stage === "thumb" ? (
                <div className={`thumb-well flex h-full w-full items-center justify-center ${cots ? "thumb-cots" : "thumb-made"}`}>
                  {picture ? (
                    // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
                    <img src={picture} alt="" className="h-full w-full object-contain p-2 sm:p-4" />
                  ) : (
                    <span className="text-xs text-muted">{part.isManual ? "Manual part" : "No thumbnail yet"}</span>
                  )}
                </div>
              ) : (
                <PartModel
                  partId={ownerPartId(part)}
                  robotId={robotId ?? null}
                  modelKey={part.modelKey}
                  view={stage}
                  onView={setStage}
                  locateButton={false}
                  flat={bent}
                  onExpand={() => setBig(true)}
                  corner={download}
                  className="h-full w-full"
                />
              )}
              {stage === "thumb" && download && <div className="absolute top-2 left-2 sm:top-3 sm:left-3">{download}</div>}
              {/* On a phone Locate is only in the big view (Harel, 2026-12-28). */}
              {canLocate && !phone && (
                <button type="button" className={`${overlay} absolute top-2 right-2 sm:top-3 sm:right-3`} aria-pressed={stage === "locate"} onClick={() => setStage(stage === "locate" ? "part" : "locate")}>
                  <Icon name={stage === "locate" ? "cube" : "locate"} className="h-3.5 w-3.5" />
                  {stage === "locate" ? "Part only" : "Locate in robot"}
                </button>
              )}
              <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-1.5 sm:bottom-3 sm:left-3">
                <MergedBadge part={part} />
              </div>
            </div>

            {/* On a robot that's playing: how often it broke (This broke is in its status menu). */}
            <PartIssues partId={part.id} robotId={placeRobot} onLeave={onClose} />

            {edit && part.isManual && (
              <div className="flex">
                <button
                  type="button"
                  className="btn-danger ml-auto"
                  onClick={async () => {
                    if (!(await askConfirm({ title: `Delete "${title}"?`, body: "It stays in Settings → Recently deleted for 30 days.", confirm: "Delete", danger: true }))) return;
                    onClose();
                    startTransition(async () => {
                      const r = await safeAction(() => deleteManualPart(part.id));
                      if (r.error) toast(r.error, true);
                    });
                  }}
                >
                  Delete part
                </button>
              </div>
            )}
          </div>

          <div className="flex min-w-0 flex-col gap-3 sm:gap-5">
            {suggest.message}
            <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] content-start items-center gap-x-2 gap-y-1.5 sm:grid-cols-[7rem_minmax(0,1fr)] sm:gap-x-3 sm:gap-y-3">
              <Row label="System">{where}</Row>
              {/* The type (In-House / COTS / Undefined) sits on the Quantity line (Harel, 2026-12-17). */}
              <Row label="Quantity" was={was("quantity")}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-mono tabular-nums">
                    <QuantityField part={part} save={save} />
                  </span>
                  <SpareTag part={part} save={save} />
                  {was("classification") !== undefined && <span className="text-xs text-muted line-through decoration-rose-400/80">{was("classification")}</span>}
                  {was("classification") !== undefined ? (
                    <Glow>
                      <TypeField part={part} save={save} />
                    </Glow>
                  ) : (
                    <TypeField part={part} save={save} />
                  )}
                </span>
              </Row>
              {/* A little bigger than the other lines: it's what people look for (Harel, 2026-12-17). */}
              <Row label="Status" was={was("status")} strong>
                <span className="flex flex-wrap items-center gap-1.5">
                  <StatusField part={part} save={save} size="lg" />
                  <AssemblyInline part={part} save={save} />
                </span>
              </Row>
              {cots ? <CotsRows part={part} save={save} was={was} /> : <MadeRows part={part} save={save} was={was} rounded={suggest.rounded} />}
              <Row label="Last edited">
                <span className="text-muted">
                  <span className="tabular-nums">{shortDay(part.lastModifiedAt)}</span>
                  {part.lastModifiedByName && ` by ${part.lastModifiedByName}`}
                  {/* The BOM version the part is at (Harel, 2026-12-19). */}
                  {part.versionLabel && !cots && (
                    <>
                      {" · at "}
                      <span className="font-mono font-semibold text-fg tabular-nums">{part.versionLabel}</span>
                    </>
                  )}
                </span>
              </Row>
            </dl>
            <InventoryLink part={part} save={save} diff={suggest.inventory} />
            {/* On the right under Inventory (Harel, 2026-12-17). */}
            <NotesBox part={part} save={save} />
            {suggest.actions}
            {/* A merged row is several parts, each with its own story. */}
            {!part.memberIds && <PartStory partId={part.id} />}
          </div>
        </div>
    </Dialog>
  );
}

// Assembly in the part window sits on the Status line, compact (Harel, 2026-12-14): once the part
// is in stock, "Assembly" sends it; once sent, − n/q + counts copies into the robot (All fills it),
// and × takes it off assembly while none are in. Any team member (work).
// A spare copy shows only the counter (Harel, 2026-12-21): the pit marks a spare used when it goes
// into the robot, and its part offers "Fabricate N more". No Send to assembly: spares stay off the
// Assembly pages.
function AssemblyInline({ part, save }: { part: CardPart; save: SaveFn }) {
  const { canWork } = usePermissions();
  if (part.memberIds || !isDone(part)) return null; // merged rows go one by one
  const spare = !!part.spareOf;
  const needed = neededInRobot(part);
  const count = inRobotOf(part);
  const all = count >= needed;
  const btn = "btn h-7 min-w-7 justify-center px-1.5 text-xs active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:min-w-9";
  if (!part.assemblySentAt && !spare)
    return canWork ? (
      <button type="button" className={btn} onClick={() => save({ sendToAssembly: true })} title="Send to assembly">
        <Icon name="wrench" className="h-3.5 w-3.5" /> Assembly
      </button>
    ) : null;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-purple-500/10 px-1 py-0.5 text-xs" title={spare ? "Spares used: in the robot" : "In the robot"}>
      {canWork && (
        <button type="button" className={btn} disabled={count === 0} onClick={() => save({ add: { inRobot: -1 } })} aria-label="One less in the robot">
          −
        </button>
      )}
      <span className={`px-0.5 font-mono font-semibold tabular-nums ${all ? "text-purple-600" : ""}`}>
        {count}/{needed} in
      </span>
      {canWork && !all && (
        <button type="button" className={btn} onClick={() => save({ add: { inRobot: 1 } })} aria-label="One more in the robot">
          +
        </button>
      )}
      {canWork && !all && needed > 1 && (
        <button type="button" className={btn} onClick={() => save({ allInRobot: true })} title="All in robot">
          All
        </button>
      )}
      {canWork && count === 0 && !spare && (
        <button type="button" className={btn} onClick={() => save({ sendToAssembly: false })} aria-label="Take off assembly" title="Take off assembly">
          ×
        </button>
      )}
    </span>
  );
}

// The part's QA checklist (Harel, 2026-12-17): its lines, its own lines and earlier QAs, read only
// when opened; while the part waits for QA a CAD member does the QA there too.
// In the Drawing menu on a computer (Harel, 2026-12-19), in ⋮ on a phone (Harel, 2026-12-17).
function QaButton({ part }: { part: CardPart }) {
  const [open, setOpen] = useState(false);
  if (part.memberIds) return null; // a merged row: its members go one by one
  const waiting = computeStatus(part) === "Ready for QA";
  return (
    <>
      <button type="button" className={`btn h-8 gap-1.5 px-2.5 text-xs active:scale-[0.98] pointer-coarse:h-9 ${waiting ? "border-amber-400/70" : ""}`} onClick={() => setOpen(true)}>
        <Icon name="review" className="h-3.5 w-3.5" />
        {waiting ? "Do QA" : "QA checklist"}
      </button>
      {open && <QaChecklist part={part} checkTo={qaNext(part)} onClose={() => setOpen(false)} onDone={() => setOpen(false)} />}
    </>
  );
}

// Robot A spares (Harel, 2026-12-13), a tag on the Quantity line and no line of their own (Harel,
// 2026-12-25): admins tap it to change how many the part needs. "Fabricate spare?" sits beside it
// once the part is in stock.
function SpareTag({ part, save }: { part: CardPart; save: SaveFn }) {
  const { canManage } = usePermissions();
  const { spares } = useBom();
  const short = useSparesShort(part);
  if (part.spareOf) return null;
  const n = part.spareQty;
  const canEdit = canManage && spares && !part.memberIds;
  if (!n && !canEdit) return null;
  const tag = (
    <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums ${n ? "border-amber-400/70 text-amber-600" : "border-dashed border-line-strong text-muted"}`} title={!n || !spares ? undefined : short === 0 ? "Spares made or on their way" : isDone(part) ? undefined : "Fabricate spare? shows once it's in stock"}>
      {n ? `+${n} spare` : "+ Spare"}
    </span>
  );
  return (
    <>
      {canEdit ? (
        <Popover hideCaret trigger={tag}>
          {(close) => (
            <div>
              <span className="label">Spares needed</span>
              <InputEditor
                type="number"
                value={String(n)}
                onCancel={close}
                onSave={(v) => {
                  const to = Number(v);
                  if (!Number.isInteger(to) || to < 0 || to > 999) return;
                  if (to !== n) save({ spareQty: to });
                  close();
                }}
              />
            </div>
          )}
        </Popover>
      ) : (
        tag
      )}
      {spares && !part.memberIds && n > 0 && isDone(part) && short > 0 && <FabricateSpare part={part} />}
    </>
  );
}

// The phone's ⋮ menu: Suggest and the drawing buttons in a list under the title bar. Closing it
// only moves the list off screen, so a drawing being made, a file uploading or a drawing window
// opened from it keeps going. A tap outside the list closes it.
// `label`: a named menu (the computer's Drawing menu) instead of ⋮.
function MoreMenu({ children, label }: { children: React.ReactNode; label?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div ref={box} className="relative">
      {label ? (
        <button type="button" className={`${open ? "btn-primary" : "btn"} h-8 gap-1.5 text-xs active:scale-[0.98]`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {label}
          <Icon name="chevron" className={`h-3 w-3 transition-transform duration-150 ${open ? "-rotate-90" : "rotate-90"}`} />
        </button>
      ) : (
        <button
          type="button"
          className="btn h-8 w-8 justify-center p-0 text-base leading-none font-bold active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9"
          aria-label="More"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="more" className="h-4 w-4" />
        </button>
      )}
      <div
        role="menu"
        aria-hidden={!open}
        // Off screen it stays mounted (see above) but out of Tab order; Escape closes it and not the window.
        inert={!open}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          setOpen(false);
        }}
        className={
          open
            ? "absolute top-full right-0 z-30 mt-1.5 flex w-52 flex-col items-stretch gap-1.5 rounded-xl border border-line-strong bg-surface p-2 shadow-[0_16px_40px_-12px_rgba(5,8,20,0.55)] [&_.btn]:w-full [&_.btn]:justify-start [&>span]:flex"
            : "fixed top-0 -left-[200vw] flex w-52 flex-col"
        }
      >
        {children}
      </div>
    </div>
  );
}

// One property. `was` is its value before a suggestion waiting in To Review changed it: the row
// then shows the old value struck through, an arrow, and the new value glowing.
function Row({ label, was, note, strong, children }: { label: string; was?: string; note?: string | null; strong?: boolean; children: React.ReactNode }) {
  return (
    <>
      <dt className={`shrink-0 sm:w-28 ${strong ? "text-sm font-semibold text-fg sm:text-base" : "text-xs text-muted sm:text-sm"}`}>{label}</dt>
      <dd className="min-w-0 py-0 text-sm font-medium break-words text-fg sm:py-0.5 sm:text-base">
        {note && <span className="mb-0.5 block text-xs font-medium text-amber-600 dark:text-amber-400">{note}</span>}
        {was === undefined ? (
          children
        ) : (
          <span className="flex min-w-0 flex-wrap items-center gap-y-1">
            <span className="text-xs text-muted line-through decoration-rose-400/80 sm:text-sm">{was}</span>
            <span className="mx-1.5 text-muted">→</span>
            <Glow>{children}</Glow>
          </span>
        )}
      </dd>
    </>
  );
}

function Glow({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <span className={`inline-flex min-w-0 items-center rounded-lg bg-sky-500/10 px-2 py-0.5 shadow-[0_0_14px_rgba(56,189,248,0.35)] ring-2 ring-sky-400/70 ${className}`}>{children}</span>;
}

// The part's note, always open to type in: it saves when the box loses focus. The card shows it
// as the yellow cloud on its thumbnail.
function NotesBox({ part, save }: { part: CardPart; save: SaveFn }) {
  const work = useCan("work");
  const phone = usePhone();
  const [text, setText] = useState(part.note ?? "");
  const [focused, setFocused] = useState(false);
  const [seen, setSeen] = useState(part.note);
  // A note changed elsewhere (another member, Undo) shows here unless it's being typed in.
  if (seen !== part.note && !focused) {
    setSeen(part.note);
    setText(part.note ?? "");
  }
  return (
    <label data-notes-box="" className="block rounded-xl border-2 border-amber-400/70 bg-amber-50 px-2.5 py-1.5 shadow-[3px_4px_0_0_rgba(245,158,11,0.25)] focus-within:border-amber-500 dark:bg-amber-400/10">
      <span className="flex items-center gap-1.5 text-[0.6875rem] font-bold tracking-wide text-amber-700 uppercase sm:text-xs dark:text-amber-300">
        <Icon name="note" className="h-3.5 w-3.5" />
        Notes
      </span>
      <textarea
        value={text}
        rows={phone ? 1 : 2}
        readOnly={!work}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          if (text.trim() !== (part.note ?? "").trim()) save({ note: text.trim() });
        }}
        placeholder={work ? "Add a note for whoever makes or orders this part…" : "No note"}
        className="mt-0.5 block w-full resize-y bg-transparent text-sm leading-snug font-semibold text-fg outline-none placeholder:font-normal placeholder:text-amber-700/50 dark:placeholder:text-amber-300/40"
      />
    </label>
  );
}

// Make the part's drawing from Onshape, or open the one it has in the drawing editor. `compact` is
// the part card's icon button. The editor goes on document.body, its clicks stopped there, so a
// press inside doesn't reach the card it was opened from.
export function DrawingAction({ partId, hasDrawing, compact = false, icon = "spark" }: { partId: string; hasDrawing: boolean; compact?: boolean; icon?: IconName }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState(false);
  async function onClick() {
    if (hasDrawing) return setOpen(true);
    setMaking(true);
    const res = await fetch(`/api/parts/${partId}/drawing`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    setMaking(false);
    if (!res.ok) return toast((await res.json().catch(() => ({}))).error ?? "Couldn't make the drawing.", true);
    router.refresh();
    setOpen(true);
  }
  const label = making ? "Making the drawing…" : hasDrawing ? "Open drawing" : "Make drawing";
  return (
    <>
      {compact ? (
        <button type="button" onClick={onClick} disabled={making} className={`overlay-btn ${making ? "animate-pulse" : ""}`} aria-label={label} title={label}>
          <Icon name={icon} />
        </button>
      ) : (
        <button type="button" onClick={onClick} disabled={making} className={`btn h-8 gap-1.5 text-xs ${making ? "animate-pulse" : ""}`}>
          <Icon name="drawing" className="h-3.5 w-3.5" />
          {label}
        </button>
      )}
      {open &&
        createPortal(
          <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
            <DrawingEditor partId={partId} onClose={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}

// The part's drawing window: the app's drawing and its drawing file (uploaded or from Onshape).
function ViewDrawingButton({ part }: { part: CardPart }) {
  const [open, setOpen] = useState(false);
  const file = part.files.find((f) => f.type === "drawing") ?? null;
  if (!part.hasDrawing && !file) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn h-8 gap-1.5 text-xs">
        <Icon name="drawing" className="h-3.5 w-3.5" />
        View drawing
      </button>
      {open && (
        <DrawingPreview
          partId={ownerPartId(part)}
          systemId={part.systemId}
          title={partTitle(part)}
          hasDrawing={!!part.hasDrawing}
          file={file}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

// Look for this part's drawing tab in the system's Onshape document (named like the part) and bring it in
// as its drawing file, then open it. Only on this click: it spends Onshape calls.
function FindDrawingButton({ part }: { part: CardPart }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState(false);
  // Shown under the button (a toast would sit behind this window).
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 7000);
    return () => clearTimeout(t);
  }, [note]);
  const file = part.files.find((f) => f.type === "drawing") ?? null;
  async function find() {
    setBusy(true);
    setNote(null);
    try {
      const r = await syncOnshapeDrawings(part.systemId, [ownerPartId(part)], true);
      if (r.linked.length || r.unchanged.length) {
        router.refresh();
        setFound(true);
      } else {
        setNote(
          r.found
            ? `None of the ${r.found} Onshape drawing tabs has this part's number or name.`
            : "No drawing tabs in this system's Onshape document.",
        );
      }
    } catch (e) {
      setNote((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={find}
        disabled={busy}
        className={`btn h-8 gap-1.5 text-xs ${busy ? "animate-pulse" : ""}`}
        title="Find this part's drawing tab in the system's Onshape document (by part number) and bring it in"
      >
        <Icon name="search" className="h-3.5 w-3.5" />
        {busy ? "Finding drawing…" : "Find drawing"}
      </button>
      {note && (
        <span role="status" className="absolute top-full right-0 z-20 mt-1.5 w-64 rounded-md bg-rose-600 px-3 py-2 text-xs font-medium text-white shadow-lg">
          {note}
        </span>
      )}
      {found && file && (
        <DrawingPreview
          partId={ownerPartId(part)}
          systemId={part.systemId}
          title={partTitle(part)}
          hasDrawing={!!part.hasDrawing}
          file={file}
          onClose={() => setFound(false)}
        />
      )}
    </span>
  );
}

// Upload a drawing file (a PDF or picture made outside the app); View drawing opens it.
// `compact` is the part card's icon button.
export function DrawingFileButton({ part, compact = false }: { part: CardPart; compact?: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const file = part.files.find((f) => f.type === "drawing");
  const label = busy ? "Uploading…" : file ? "Replace drawing file" : "Add drawing file";
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className={`${compact ? "overlay-btn" : "btn h-8 gap-1.5 text-xs"} ${busy ? "animate-pulse" : ""}`}
        aria-label={compact ? label : undefined}
        title={file ? `Replace ${file.filename}` : "Upload a drawing file"}
      >
        <Icon name="download" className={compact ? "rotate-180" : "h-3.5 w-3.5 rotate-180"} />
        {!compact && label}
      </button>
      <input
        ref={input}
        type="file"
        hidden
        accept=".pdf,.png,.jpg,.jpeg,.webp,.svg,.dxf,.dwg,image/*,application/pdf"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(true);
          const error = await upload({ kind: "part", id: ownerPartId(part) }, "drawing", f);
          setBusy(false);
          if (error) toast(error, true);
          else router.refresh();
        }}
      />
    </>
  );
}

// The inventory item the part is linked to, and the Inventory page's search box to link it: an
// item on the shelf, a store product or a custom item, added and linked in one go.
function InventoryLink({ part, save, diff }: { part: CardPart; save: SaveFn; diff: InventoryDiff }) {
  const work = useCan("work");
  const { inventory } = useBom();
  const { openItem } = useInventoryPopup();
  const [q, setQ] = useState("");
  const [data, setData] = useState<Awaited<ReturnType<typeof inventoryPicker>> | null>(null);
  useEffect(() => {
    let cancelled = false;
    // A GET read, not an action: a save clicked while the window opens doesn't wait for it.
    read("inventoryPicker").then((d) => !cancelled && setData(d));
    return () => {
      cancelled = true;
    };
  }, []);
  const itemId = part.inventoryItemId;
  const name = itemId ? (data?.items.find((i) => i.id === itemId)?.name ?? inventory.find((i) => i.id === itemId)?.name ?? part.shelf?.itemName ?? "Inventory item") : null;
  // Open at first, unless that pushes the notes under it past the window's bottom (Harel,
  // 2026-12-24). Watched while the window fills in, until it's first touched: after that only a
  // press here folds it.
  const [open, setOpen] = useState(true);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    const column = box.current?.parentElement;
    const dialog = column?.closest("dialog");
    if (!column || !dialog) return;
    const fits = new ResizeObserver(() => {
      const notes = column.querySelector("[data-notes-box]")?.getBoundingClientRect();
      // flushSync: folded before the window is first painted, not a frame later.
      if (notes?.height && notes.bottom + dialog.scrollTop > dialog.getBoundingClientRect().bottom) flushSync(() => setOpen(false));
    });
    fits.observe(column);
    const stop = () => fits.disconnect();
    dialog.addEventListener("pointerdown", stop, { once: true });
    dialog.addEventListener("keydown", stop, { once: true });
    return () => {
      stop();
      dialog.removeEventListener("pointerdown", stop);
      dialog.removeEventListener("keydown", stop);
    };
  }, []);

  return (
    <section ref={box} className="space-y-1.5 sm:space-y-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="press flex w-full min-w-0 items-center gap-1.5 text-left text-xs font-semibold tracking-wide text-subtle uppercase pointer-coarse:min-h-9">
        <Icon name="box" className="h-3.5 w-3.5 shrink-0" />
        <span className="shrink-0">Inventory</span>
        {!open && <span className="min-w-0 truncate font-medium tracking-normal normal-case text-muted">· {name ?? "Not linked"}</span>}
        <Icon name="chevron" className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? "-rotate-90" : "rotate-90"}`} />
      </button>
      {open && (
      <>
      {diff?.pending && (
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted line-through decoration-rose-400/80">{name ?? "Unlinked"}</span>
          <span className="shrink-0 text-muted">→</span>
          <Glow className="min-w-0 flex-1 py-2">
            <span className="min-w-0 flex-1 truncate font-semibold text-fg" title={diff.pending}>
              {diff.pending}
            </span>
            <span className="ml-2 shrink-0 text-xs text-muted">links on Approve</span>
          </Glow>
        </div>
      )}
      {itemId && diff && !diff.pending && (
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="shrink-0 text-muted line-through decoration-rose-400/80">{diff.was}</span>
          <span className="shrink-0 text-muted">→</span>
        </div>
      )}
      {itemId && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3 py-1.5 text-sm sm:py-2 ${
            diff && !diff.pending ? "border-transparent bg-sky-500/10 shadow-[0_0_14px_rgba(56,189,248,0.35)] ring-2 ring-sky-400/70" : "border-emerald-500/40 bg-emerald-500/5"
          }`}
        >
          <span className="min-w-0 flex-1 truncate font-semibold text-fg" title={name ?? undefined}>
            {name}
          </span>
          <button type="button" className="btn h-8 text-xs" onClick={() => openItem(itemId)}>
            Open
          </button>
          {work && (
            <button type="button" className="btn h-8 text-xs" onClick={() => save({ inventoryItemId: null })}>
              Unlink
            </button>
          )}
        </div>
      )}
      {!itemId && !work && <p className="text-sm text-subtle">Not linked to an inventory item.</p>}
      {work && !itemId && <AddBox
        q={q}
        setQ={setQ}
        items={data?.items ?? []}
        categories={data?.categories ?? []}
        locations={data?.locations ?? []}
        conditions={data?.conditions ?? []}
        defaultCategory={null}
        placeholder="Link an inventory item: search, paste a link or add one"
        onPick={(id) => save({ inventoryItemId: id })}
        searchFor={partTitle(part)}
        floating
      />}
      </>
      )}
    </section>
  );
}

type InventoryDiff = { was: string; pending: string | null } | null;

const formatOld = formatReviewValue;

// Suggest runs the site's setup rules and auto-link on this one part. Whatever waits in To Review
// for it (from Suggest, Suggest setup, auto-link or a member's Claude) shows on the rows it changed
// as "old → new", with big Approve (keep it) and Reject (put the old values back) at the bottom
// right of the window. Suggest sits in the title bar.
function useSuggest(part: CardPart, enabled: boolean): {
  suggestButton: React.ReactNode;
  message: React.ReactNode;
  actions: React.ReactNode;
  was: Record<string, string>;
  inventory: InventoryDiff;
  rounded: string | null;
} {
  const review = useCan("review") && enabled;
  const [state, setState] = useState<PartReviewState | undefined>(undefined);
  const [busy, setBusy] = useState<"suggest" | "approve" | "reject" | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  // Read again whenever the part changes (a save, an Approve elsewhere, a refresh).
  const version = part.lastModifiedAt.getTime();
  useEffect(() => {
    if (!review) return;
    let cancelled = false;
    read("partReviewState", part.id).then((s) => !cancelled && setState(s));
    return () => {
      cancelled = true;
    };
  }, [review, part.id, version, tick]);
  if (!review) return { suggestButton: null, message: null, actions: null, was: {}, inventory: null, rounded: null };

  const run = async (kind: "suggest" | "approve" | "reject") => {
    setBusy(kind);
    setNote(null);
    const r = kind === "suggest" ? await safeAction(() => suggestPart(part.id)) : kind === "approve" ? await safeAction(() => approveParts([part.id])) : await safeAction(() => rejectParts([part.id]));
    setBusy(null);
    if (r.error) return toast(r.error, true);
    setNote(r.message ?? null);
    setTick((t) => t + 1);
  };
  const waiting = !!state && (state.fields.length > 0 || !!state.pendingItem);

  const was: Record<string, string> = {};
  let inventory: InventoryDiff = null;
  if (waiting && state) {
    for (const [field, c] of Object.entries(state.changes)) {
      if (field !== "inventoryItemId") was[field] = formatOld(field, c.from, state.itemNames);
    }
    const linked = state.changes.inventoryItemId;
    if (state.pendingItem) inventory = { was: "Unlinked", pending: state.pendingItem };
    else if (linked) inventory = { was: formatOld("inventoryItemId", linked.from, state.itemNames), pending: null };
  }

  const suggestButton = (
    <button type="button" className={`btn h-8 gap-1.5 text-xs active:scale-[0.98] ${busy === "suggest" ? "animate-pulse" : ""}`} disabled={!!busy} onClick={() => run("suggest")} title="Guess material, machines and the inventory item for this part">
      <SuggestIcon className="h-3.5 w-3.5 text-amber-500" />
      {busy === "suggest" ? "Suggesting…" : "Suggest"}
    </button>
  );
  const actions = waiting ? (
    <div className="mt-auto flex items-center justify-end gap-3 pt-1 sm:pt-4">
      <button
        type="button"
        className={`rounded-xl border border-rose-500/50 bg-rose-500/15 px-5 py-2.5 text-sm font-semibold text-rose-700 transition-colors duration-150 hover:bg-rose-500/25 active:scale-[0.98] disabled:opacity-60 dark:text-rose-200 ${busy === "reject" ? "animate-pulse" : ""}`}
        disabled={!!busy}
        onClick={() => run("reject")}
        title="Put the old values back"
      >
        {busy === "reject" ? "Rejecting…" : "Reject"}
      </button>
      <button
        type="button"
        className={`rounded-xl border border-emerald-500/60 bg-emerald-500/20 px-5 py-2.5 text-sm font-semibold text-emerald-700 shadow-[0_0_16px_rgba(16,185,129,0.25)] transition-colors duration-150 hover:bg-emerald-500/30 active:scale-[0.98] disabled:opacity-60 dark:text-emerald-200 ${busy === "approve" ? "animate-pulse" : ""}`}
        disabled={!!busy}
        onClick={() => run("approve")}
        title="Keep the suggested values"
      >
        {busy === "approve" ? "Approving…" : "Approve"}
      </button>
    </div>
  ) : null;
  // No "Suggest suggested …" box over the properties while it waits: the changed rows already show
  // old → new (Harel, 2026-12-19). Only Suggest's own answer when it changed nothing.
  const message = !waiting && note ? (
    <p className="text-sm text-muted">{note}</p>
  ) : null;
  // Suggest's "Rounded to nearest: 40 mm tube (part is 41.59 mm)" (rules.ts), shown in amber above
  // the material while the suggestion waits (Harel, 2026-11-21).
  const rounded = waiting ? (/Rounded to nearest: .*?\(part is [^)]*\)/.exec(state?.reason ?? "")?.[0] ?? null) : null;
  return { suggestButton, message, actions, was, inventory, rounded };
}

// Material and each machine with how many are done there.
type Was = (field: string) => string | undefined;

function MadeRows({ part, save, was, rounded }: { part: CardPart; save: SaveFn; was: Was; rounded: string | null }) {
  return (
    <>
      <Row label="Material" was={was("material")} note={rounded}>
        <MaterialField part={part} save={save} />
      </Row>
      {machineSlotsShown(part).map((slot, i, all) => {
        // The QA tick between this process and the next sits on this one's row (Harel, 2026-11-20).
        const next = all[i + 1];
        // The process the part is at now is highlighted (Harel, 2026-11-20).
        const now = slot.n === currentSlotN(part) && !!slot.machine;
        return (
          <Row key={slot.n} label={slot.label} was={was(slot.n === 1 ? "process1" : slot.n === 2 ? "process2" : "")}>
            <span className={`flex min-w-0 flex-wrap items-center gap-2 ${now ? "rounded-md bg-accent/10 px-1.5 py-0.5 font-semibold text-accent ring-1 ring-accent/50" : ""}`}>
              <MachineField part={part} save={save} slot={slot} placeholder="None" />
              {slot.machine && slot.n === 1 && <span className="text-xs text-muted tabular-nums">{slot.done}/{part.quantity}</span>}
              {slot.n > 1 && <span className="text-xs text-muted tabular-nums">{slot.done}/{part.quantity}</span>}
              {next && <QaNeededField part={part} save={save} slot={next} />}
              {now && <span className="text-[0.6875rem] font-bold uppercase">Now</span>}
              {/* "+ Add" on the last process's line, so it fits on a phone (Harel, 2026-12-17). */}
              {!next && (part.process1 || part.addedProcesses.length > 0) && (
                <AddProcessField part={part} save={save} label="+ Add" className="rounded-full border border-dashed border-line-strong px-2.5 py-0.5 text-xs font-normal" />
              )}
            </span>
          </Row>
        );
      })}
    </>
  );
}

// Where to buy it, the price and the shelf.
function CotsRows({ part, save, was }: { part: CardPart; save: SaveFn; was: Was }) {
  const currency = useCurrency();
  // No prices on the BOM (Harel, 2026-12-27): they're for Orders. A price change to review still shows.
  const onBom = usePathname().startsWith("/robots/");
  const total = cotsTotal(part);
  const links = part.cotsLinks ?? [];
  return (
    <>
      <Row label="Where to buy" was={was("cotsLinks")}>
        {links.length ? (
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {links.map((l) => (
              <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-sky-600 underline-offset-2 hover:underline dark:text-sky-400">
                {siteOf(l)}
              </a>
            ))}
          </span>
        ) : (
          <span className="text-subtle">No links yet</span>
        )}
      </Row>
      {(!onBom || was("unitPrice")) && (
        <Row label="Price" was={was("unitPrice")}>
          {part.unitPrice == null || total == null ? (
            <span className="text-subtle">—</span>
          ) : (
            <span className="font-mono tabular-nums">
              {formatPrice(part.unitPrice, currency)} each · {formatPrice(total, currency)}
            </span>
          )}
        </Row>
      )}
      <Row label="Stock">
        {part.shelf ? <ShelfPill part={part} shelf={part.shelf} save={save} /> : <span className="font-mono tabular-nums">{part.stockCount}/{part.quantity} in stock</span>}
        <TakenTag part={part} save={save} />
      </Row>
    </>
  );
}
