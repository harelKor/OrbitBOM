"use client";

import { CALL_COSTS, costHint, exportManyCost } from "@/config/callCosts";
import { createContext, useContext, useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { createPortal, flushSync } from "react-dom";
import dynamic from "next/dynamic";
import { areaOfMachine, batchPrinters, getMachine, isPrinter } from "@/config/machines";
import type { Priority } from "@/config/priorities";
import { STATUSES, processStatusOf, statusLabel, type StatusName } from "@/config/statuses";
import { removeBatchGcode } from "@/app/(app)/files-actions";
import { deleteGroup, removeFromGroup, updateGroup } from "@/app/(app)/groups/actions";
import { upload } from "@/components/bom/FilesField";
import { OptionList, Popover } from "@/components/bom/Popover";
import { DIM_BUT_UNDO, StrikeLine, cadFormat, label as exportLabel } from "@/components/bom/PartCard";
import { partTitle, type CardPart } from "@/components/bom/types";
import { useCan, useMode } from "@/components/shell/ModeContext";
import { asksWhy, NOTE_STATUSES, pickableStatuses } from "@/components/shell/mode";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { buildTotal, hoursText } from "@/lib/print/build";
import { notSavedMessage, safeAction } from "@/lib/safeAction";
import { CutName, NAME_BOX } from "@/components/ui/CutName";
import { LocalTime } from "@/components/ui/LocalTime";
import { getStatus } from "@/config/statuses";
import { textOn } from "@/components/bom/options";
import { StatusPill } from "@/components/ui/StatusPill";
import { askConfirm } from "@/components/ui/useConfirm";
import { READY_STATUS, fabBatchProblems, isFabFinished } from "@/lib/fab";
import { type PartChanges } from "@/lib/parts/changes";
import { computeStatus, isDone } from "@/lib/status";
import { statusTint, tint } from "@/components/ui/statusTint";
import { cameOf } from "@/lib/factory/packSent";
import { downloadPack, SentButton, SentList, useWorksFactory } from "@/components/factory/PackSent";
import { downloadExport, prepareExport } from "@/components/bom/downloadExport";
import { MakerOptions } from "./MakerOptions";
import { BatchLayoutDialog } from "./BatchLayoutDialog";
import { FactoryStatusButton } from "@/components/factory/FactoryStatusButton";
import { collageGrid, placeOf, type Place } from "./collage";
import { type FabLayout, BATCH_PRIORITIES, priorityColor, rank, DRAG_TYPE, batchStage, FINISHED_COLOR, type Batch, type DragLoad } from "./fabModel";
import { fabOutdated } from "@/components/versions/FabChanged";
import { printStickers, stickerIds } from "@/components/stickers/StickerHost";
import { StatusNoteDialog } from "@/components/bom/fields";
import { isSecondary, isSentBack } from "./SecondaryNotes";
import { ASK_LABEL, BatchStockLines, type StockAsk } from "./BatchStockWindow";
import type { StockQuestion } from "@/lib/fab/stockPlan";

const BuildWindow = dynamic(() => import("./BuildWindow").then((m) => m.BuildWindow), { ssr: false });
const PlatesWindow = dynamic(() => import("./PlatesWindow").then((m) => m.PlatesWindow), { ssr: false });

export { collageGrid };

// One open batch per section: opening a batch closes the one that was open.
export const OpenBatchContext = createContext<{ id: string | null; set: (id: string | null) => void } | null>(null);

// An open batch stays in its slot; its parts open in a strip the whole width of the section, in
// the grid row right under the batch's row (or beside it, below). So opening and closing never moves a card sideways or
// leaves a hole: only the rows below slide down and back (Harel, 2026-11-04). The strip's row is
// counted from the cards' tops (other batches' strips skipped) and placed explicitly, so the cards
// after the batch in its row stay beside it. Card and strip share one outline: the card's runs down
// a neck into the strip's, whose top edge is cut away under it, so it's plain which card the strip
// belongs to. A click anywhere off the two closes it.
// A batch that ends its row, with room beside it for all its parts, opens sideways instead: the
// strip fills the rest of its own row, joined to the card's right side (Harel, 2026-11-04).
const PANEL_MS = 220;

// A fab batch: a collage of its parts, who makes it (on top of the collage; glowing when it's
// you) and, closed, the day it was made, its machine and material, one status for all of them
// (named as the machine calls it), one download menu (Layout, Layout STEP, All STEP, Layout DXF, All DXF) and
// its G-code. Clicking the card opens it in place, with each part's own status; cards dropped on
// it join it. Batches show no name: machine and material say which one it is (Harel,
// 2026-11-04). Delete is in Edit mode.
// `pack`: a Factory Fab pack, the same card without who makes it, machine and material, Auto
// Layout or G-code; its status is the big factory status button and its download is one zip of
// every part (Harel, 2026-11-04).
// `cart`: an Order List cart (with `pack`): its vendor as the title, its order status, its cart
// button in place of the downloads, its delivery date where a batch shows who makes it, and no
// priority, all opening the same way (Harel, 2026-11-05).
// `subtotal`: what the cart costs, in ₪ (Harel, 2026-12-31), or nothing when prices are hidden.
export type CartActions = { button: React.ReactNode; status: React.ReactNode; delivery: React.ReactNode; subtotal?: React.ReactNode; onDelete: () => void; onRemove: (partId: string) => void };
export function BatchCard({
  batch,
  members,
  save,
  card,
  layout = "cards",
  draggable,
  memberNames,
  buildNames = [],
  me,
  onDropParts,
  pack = false,
  title,
  cart,
  arrival = false,
  position,
  question = null,
  onAsk,
  work,
}: {
  batch: Batch;
  members: CardPart[];
  save: (ids: string[], changes: PartChanges) => void;
  card: (p: CardPart, inBatch?: { batch: Batch; members: CardPart[] }) => React.ReactNode;
  layout?: FabLayout;
  draggable: boolean;
  memberNames: string[];
  buildNames?: string[]; // the Build team: listed first, in yellow (Harel, 2026-12-17)
  me: string;
  onDropParts?: (load: DragLoad) => void;
  pack?: boolean;
  title?: string; // a pack's name on the card (Zivudim's: its material)
  cart?: CartActions;
  arrival?: boolean; // holds a part this member hasn't seen arrive (src/lib/seen.ts): the card glows
  position?: number; // its place in its section: a new priority can move an open batch, and its strip must follow
  question?: StockQuestion; // what its sheet waits for (lib/fab/stockPlan.ts), as a button in the open batch
  onAsk?: (ask: StockAsk) => void; // opens that window; left out where the batch's sheet isn't shown
  // Shop Fab's Work mode: its next step as a big button, and whose it is, in place of the maker and
  // priority boxes (the priority is only the text's colour). `corner`: a control on the picture's top left. `loose`: parts taken together that aren't a batch at this machine yet.
  // `sent`: moved to QA on this visit, struck through until the member leaves (Harel, 2026-12-26).
  // `pieces`: made so far, while it's being made. `sentBack`: the part QA sent back and why, in place of the parts' names.
  work?: { action: React.ReactNode; who: React.ReactNode; corner: React.ReactNode; loose: boolean; sent?: boolean; pieces?: { made: number; of: number } | null; sentBack?: string | null };
}) {
  // Fab batches are Build Team work: any team renames, deletes and re-statuses them.
  const edit = useCan("work");
  const worksFactory = useWorksFactory();
  // One status for the whole batch. Reproduction and Secondary Production ask the Build Team why once, and
  // the reason joins each part's note (Harel, 2027-01-02); CAD sets them on each part.
  const { mode } = useMode();
  const pickable = pickableStatuses(mode);
  const [asking, setAsking] = useState<string | null>(null);
  const section = useContext(OpenBatchContext);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = section ? section.id === batch.id : ownOpen;
  const setOpen = (next: boolean) => (section ? section.set(next ? batch.id : null) : setOwnOpen(next));
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [buildOpen, setBuildOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [madeBy, setMadeBy] = useState(batch.madeBy ?? "");
  const [priority, setPriority] = useState(batch.priority);
  // Follow the saved maker and priority when they change from elsewhere (another phone, a refresh).
  const [printer, setPrinter] = useState(batch.printer ?? "");
  const [saved, setSaved] = useState({ madeBy: batch.madeBy, priority: batch.priority, printer: batch.printer });
  if (saved.madeBy !== batch.madeBy || saved.priority !== batch.priority || saved.printer !== batch.printer) {
    setSaved({ madeBy: batch.madeBy, priority: batch.priority, printer: batch.printer });
    setPrinter(batch.printer ?? "");
    setMadeBy(batch.madeBy ?? "");
    setPriority(batch.priority);
  }
  const [, startTransition] = useTransition();
  // A batch detail saved behind the change shown: a failed save puts the saved value back and says why.
  const saveDetail = (details: Parameters<typeof updateGroup>[1], undo: () => void) =>
    startTransition(async () => {
      const r = await safeAction(() => updateGroup(batch.id, details));
      if (r.error) {
        undo();
        toast(r.error, true);
      }
    });
  const statuses = [...new Set(members.map((p) => computeStatus(p)))];
  const shared = statuses.length === 1 ? statuses[0] : null;
  const lowest: CardPart | undefined = members.reduce((a, p) => (rank(p) < rank(a) ? p : a), members[0]);
  const stage = batchStage(members, batch.machine);
  // A finished batch drops its priority colour.
  const textColor = stage === "finished" ? undefined : priorityColor(priority);
  const materials = [...new Set(members.map((p) => p.material ?? ""))];
  const material = !members.length ? "No parts left" : materials.length === 1 ? materials[0] || "No material" : "Mixed materials";
  const machineName = batch.machine ? (getMachine(batch.machine)?.name ?? batch.machine) : null;
  // A Shop Fab batch that breaks the batch rules (no material, mixed stock, a part not at its
  // machine): flagged, never changed for the team (audit 2026-11-20).
  const problems = pack ? [] : fabBatchProblems(batch.machine, members);
  const warn = problems.length > 0 && (
    <div className="flex min-w-0 items-center gap-1 text-xs font-semibold text-bad" title={problems.join(" · ")}>
      <span aria-hidden>⚠</span>
      <span className="min-w-0 truncate">{problems.join(" · ")}</span>
    </div>
  );
  const askButton = question && onAsk && edit && (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onAsk(question);
      }}
      className="press flex min-h-8 items-center gap-1 self-start rounded-full bg-amber-400 px-2.5 text-xs font-bold text-slate-950 hover:bg-amber-300 active:scale-[0.98] pointer-coarse:min-h-9"
    >
      <Icon name="layers" className="h-3.5 w-3.5" />
      {ASK_LABEL[question]}
    </button>
  );
  // What the batch is called in labels and questions, now that it shows no name.
  const what = cart ? `the ${title} cart` : pack ? (title ? `the ${title} pack` : "the pack") : `the ${[machineName, material].filter(Boolean).join(" ")} batch`;
  const downloads = machineFiles(members);
  const notDone = members.filter((p) => !isDone(p));
  // "Set status for all" leaves finished parts alone (it would send them back to the machine);
  // a batch that is all finished takes it on every part.
  const statusTargets = (notDone.length ? notDone : members).map((p) => p.id);
  // The batch's status as its machine names it; a batch waiting to start is Batched (Harel, 2026-12-25;
  // was Ready to Fab, which read like the CAD Team's Released).
  const label = (status: string) => (stage === "readyToFab" && status === READY_STATUS ? "Batched" : statusLabel(status, batch.machine));
  // Released P2+ / In Process 2+ are each part's own numbered status: not set for a whole batch.
  const statusOptions = STATUSES.filter((s) => (!pickable || pickable.includes(s.name)) && !processStatusOf(s.name)).map((s) => ({ value: s.name, label: s.name === READY_STATUS ? "Batched" : statusLabel(s.name, batch.machine), color: s.color }));
  const thumbs = members.slice(0, 9);
  // Parts to make again, in red on the picture: not when the batch's own status already says it (Harel, 2027-01-02).
  const again = members.some(isSentBack) && !(shared && NOTE_STATUSES.includes(shared));
  // A part changed since it was released, or since the factory was sent its file.
  const changed = members.some(fabOutdated) || !!batch.sent?.lines.some((l) => l.changed);
  const came = batch.sent?.at ? cameOf(batch.sent) : null;

  const mine = !pack && !!madeBy && madeBy === me;
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const list = layout === "list";
  const [place, setPlace] = useState<Place | null>(null);
  const side = !!place?.column;
  // Where the card sits by the strip (px, from the strip's top left), for the shared outline: over
  // it (`gap` between them) or, opened sideways, to its left (`gapX`).
  const [tab, setTab] = useState<{ left: number; width: number; gap: number; strip: number; top: number; height: number; gapX: number; stripHeight: number } | null>(null);
  const placeNow = () => setPlace((p) => {
    // Work's cards share one height, so a strip beside one would stretch its whole row (Harel, 2026-12-26).
    const next = placeOf(ref.current, members.length, !work, panelRef.current);
    return p && next && p.row === next.row && p.column === next.column ? p : next;
  });
  // The observer below keeps the part count it was made with, so it asks through an effect event.
  const relayout = useEffectEvent(placeNow);
  const toggle = () => {
    if (!open) placeNow();
    setOpen(!open);
  };
  // The strip stays mounted while it folds shut: `shown` drives its height (0fr / 1fr), `mounted`
  // whether it's there at all.
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setMounted(true);
    else setShown(false);
  }
  useEffect(() => {
    if (open && mounted && !shown) {
      // Two frames, so the folded strip is on screen before it unfolds.
      let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setShown(true))));
      return () => cancelAnimationFrame(frame);
    }
    if (!open && mounted) {
      const timer = setTimeout(() => setMounted(false), PANEL_MS);
      return () => clearTimeout(timer);
    }
  }, [open, mounted, shown]);
  // Cards around it can move (a filter, the window, another batch's strip): keep the strip's row
  // and the outline's neck in step. The List view is zoomed by the card size slider: rects come in
  // screen pixels, the strip's styles are in its own (zoomed) pixels, so they're divided back.
  useEffect(() => {
    const grid = ref.current?.parentElement;
    if (!mounted || !grid) return;
    const measure = () => {
      relayout();
      const c = ref.current?.getBoundingClientRect();
      const s = panelRef.current?.getBoundingClientRect();
      if (!c || !s) return;
      const z = (panelRef.current as HTMLElement & { currentCSSZoom?: number }).currentCSSZoom || 1;
      const next = {
        left: (c.left - s.left) / z,
        width: c.width / z,
        gap: Math.max(s.top - c.bottom, 0) / z,
        strip: s.width / z,
        top: (c.top - s.top) / z,
        height: c.height / z,
        gapX: Math.max(s.left - c.right, 0) / z,
        stripHeight: s.height / z,
      };
      const same = (t: typeof next) => (Object.keys(next) as (keyof typeof next)[]).every((k) => Math.abs(t[k] - next[k]) < 0.25);
      setTab((t) => (t && same(t) ? t : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (ref.current) observer.observe(ref.current);
    if (panelRef.current) observer.observe(panelRef.current);
    // Another batch's strip coming or going moves the rows: follow before it's drawn.
    const strips = new MutationObserver(() => flushSync(measure));
    strips.observe(grid, { childList: true });
    // The tap that opens it leaves the card pressed (scale 0.98) for its 150 ms way back, and rects
    // count that: measured then, the outline's join sat 2 px off (Harel, 2026-12-04). Again once it ends.
    const card = ref.current;
    const settled = (e: TransitionEvent) => e.propertyName === "transform" && measure();
    card?.addEventListener("transitionend", settled);
    return () => {
      observer.disconnect();
      strips.disconnect();
      card?.removeEventListener("transitionend", settled);
    };
  }, [mounted, position]);
  const closeOnOutside = useEffectEvent((e: MouseEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    // A batch card's own click opens or closes it; windows and menus (Auto Layout, a part) and
    // controls that vanished with the click (a menu's option) aren't "outside".
    if (!t?.isConnected || ref.current?.contains(t) || panelRef.current?.contains(t) || t.closest("[data-batch-card], [role=dialog], dialog")) return;
    setOpen(false);
  });
  useEffect(() => {
    if (!open) return;
    document.addEventListener("click", closeOnOutside);
    return () => document.removeEventListener("click", closeOnOutside);
  }, [open]);
  const batchTint = !lowest ? undefined : stage === "finished" || isFabFinished(lowest) ? tint(FINISHED_COLOR) : statusTint(computeStatus(lowest));
  // The card's tint with its border colour given per side, so opening (which recolours some
  // sides) never mixes the shorthand with its parts.
  const { borderColor: tintBorder, ...tintFill } = batchTint ?? {};
  const cardTint: React.CSSProperties = tintBorder
    ? { ...tintFill, borderTopColor: tintBorder, borderRightColor: tintBorder, borderBottomColor: tintBorder, borderLeftColor: tintBorder }
    : tintFill;
  const userBox = work ? (
    work.corner || work.who && (
      <CutName className="border border-line-strong px-2 py-0.5 text-[0.6875rem] font-bold text-fg shadow-sm" lineClass="rounded-full bg-surface/90 backdrop-blur-md" box="top-0 left-0 max-w-full rounded-xl bg-surface">
        {work.who}
      </CutName>
    )
  ) : (
    <select
      value={madeBy}
      disabled={!edit}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        setMadeBy(e.target.value);
        saveDetail({ madeBy: e.target.value || null }, () => setMadeBy(batch.madeBy ?? ""));
      }}
      aria-label={`Who makes ${what}`}
      title={mine ? "You make this batch" : undefined}
      className={`press max-w-full min-w-0 cursor-pointer truncate rounded-full border bg-surface/90 px-2 py-0.5 text-[0.6875rem] font-bold shadow-sm backdrop-blur-md transition-shadow hover:border-accent focus:outline-none pointer-coarse:min-h-9 pointer-coarse:text-xs ${
        mine ? "border-sky-400 text-info shadow-[0_0_10px_2px_rgba(56,189,248,0.55)]" : "border-line-strong text-fg"
      }`}
    >
      <option value="">Nobody yet</option>
      <MakerOptions buildNames={buildNames} memberNames={memberNames} current={batch.madeBy} />
    </select>
  );
  // The printer a 3D Printing batch is on, where Shop Fab's shows who makes it (Harel, 2027-01-01).
  // Yellow until one is picked: batches from before, or whose printer isn't known yet.
  const printers = pack ? batchPrinters(batch.machine) : [];
  const printerBox = printers.length > 0 && (
    <select
      value={printer}
      disabled={!edit}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        setPrinter(e.target.value);
        saveDetail({ printer: e.target.value || null }, () => setPrinter(batch.printer ?? ""));
      }}
      aria-label={`Printer of ${what}`}
      className={`press max-w-full min-w-0 cursor-pointer truncate rounded-full border px-2 py-0.5 text-[0.6875rem] font-bold shadow-sm transition-shadow hover:border-accent focus:outline-none pointer-coarse:min-h-9 pointer-coarse:text-xs ${
        printer ? "border-line-strong bg-surface/90 text-fg backdrop-blur-md" : "border-amber-500 bg-amber-400 text-slate-950"
      }`}
    >
      <option value="">Printer?</option>
      {printers.map((p) => (
        <option key={p.id} value={p.id} translate="no" className="bg-surface text-fg">
          {p.name}
        </option>
      ))}
    </select>
  );
  // Claude's build of a print pack (Harel, 2027-01-01): over the picture, so a card keeps its height when one comes.
  const build = pack ? batch.build : null;
  const buildTime = build && buildTotal(build.plates);
  const buildButton = build && (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setBuildOpen(true);
      }}
      title={build.old.length ? "The pack changed since this build was made" : "What it takes, what was set for each part, and the file for Bambu Studio"}
      className={`press pointer-events-auto flex max-w-full min-w-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] font-bold shadow-sm transition-shadow hover:border-accent active:scale-[0.98] pointer-coarse:min-h-9 pointer-coarse:text-xs ${
        build.old.length ? "border-amber-500 bg-amber-400 text-slate-950" : "border-line-strong bg-surface/90 text-fg backdrop-blur-md"
      }`}
    >
      <Icon name="layers" className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 truncate">Claude</span>
      {build.old.length > 0 ? <span className="shrink-0">· <span>Out of date</span></span> : buildTime && <span className="shrink-0 tabular-nums">· <span>{hoursText(buildTime.seconds)}</span></span>}
    </button>
  );
  const buildDialog =
    build &&
    buildOpen &&
    createPortal(
      <div onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
        <BuildWindow build={build} name={title || batch.name} onClose={() => setBuildOpen(false)} />
      </div>,
      document.body,
    );
  // Controls inside the card don't open or close it.
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  // Cards from elsewhere dropped on the batch join it (a whole batch doesn't).
  const dropProps = onDropParts && {
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      setOver(true);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
    },
    onDrop: (e: React.DragEvent) => {
      setOver(false);
      const raw = e.dataTransfer.getData(DRAG_TYPE);
      if (!raw) return;
      e.preventDefault();
      e.stopPropagation();
      const load = JSON.parse(raw) as DragLoad;
      if (!load.whole && load.batch !== batch.id && load.ids.length) onDropParts(load);
    },
  };

  const dragStart = (e: React.DragEvent) =>
    e.dataTransfer.setData(
      DRAG_TYPE,
      JSON.stringify({ ids: (notDone.length ? notDone : members).map((p) => p.id), from: stage, batch: batch.id, whole: true } satisfies DragLoad),
    );
  const statusMenu = cart ? cart.status : !members.length ? null : pack ? (
    <FactoryStatusButton
      status={shared}
      compact={list}
      area={areaOfMachine(batch.machine) ?? "factory"}
      machine={batch.machine ?? ""}
      count={members.length}
      onPick={(v) => save(statusTargets, { status: v as StatusName })}
    />
  ) : (
    <>
    <Popover locked={!edit || mode === "cad"} trigger={<StatusPill status={shared ?? "Mixed"} label={shared ? label(shared) : undefined} size={list ? "sm" : "md"} />}>
      {(close) => (
        <OptionList
          options={statusOptions}
          value={shared}
          placeholder="Set status for all…"
          onPick={(v) => {
            // Each part at its own process: a CNC batch's Released keeps the laser's count (audit 2026-11-25, FAB-2).
            if (v && asksWhy(mode, v)) setAsking(v);
            else if (v) save(statusTargets, { status: v as StatusName, atProcess: true });
            close();
          }}
        />
      )}
    </Popover>
    {asking && (
      <StatusNoteDialog
        name={members.length === 1 ? partTitle(members[0]) : [material, machineName].filter(Boolean).join(" · ")}
        status={asking}
        onClose={() => setAsking(null)}
        onConfirm={(why) => {
          save(statusTargets, { status: asking as StatusName, ...why });
          setAsking(null);
        }}
      />
    )}
    </>
  );
  // When it came to that status, in the status's own colour, where the card has room (Harel, 2027-01-02).
  const movedAt = shared && !cart ? latest(members.map((p) => p.statusAt)) : null;
  const statusDate = shared && movedAt && <StatusDate at={movedAt} status={shared} label={label(shared)} />;
  // Only while the batch is open (Harel, 2026-12-27). A cart has none.
  const prioritySelect = work || !open || cart ? null : (
    <select
      value={priority}
      disabled={!edit}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        const next = e.target.value as Priority;
        setPriority(next);
        saveDetail({ priority: next }, () => setPriority(batch.priority));
      }}
      aria-label={`Priority of ${what}`}
      className="cursor-pointer rounded-full border border-line-strong bg-surface px-2 py-1 text-xs font-bold pointer-coarse:min-h-9"
      style={textColor ? { color: textColor } : undefined}
    >
      <option value="normal">No priority</option>
      {BATCH_PRIORITIES.map((p) => (
        <option key={p.value} value={p.value}>
          {p.label}
        </option>
      ))}
    </select>
  );
  const autoLayoutButton = (
    <button
      className="press flex items-center gap-1 rounded-full border border-line-strong bg-surface px-2.5 py-1 text-xs font-bold text-fg-2 transition-colors duration-150 hover:border-sky-400/40 hover:text-sky-500 active:scale-[0.98] pointer-coarse:min-h-9 pointer-coarse:px-3"
      onClick={() => setLayoutOpen(true)}
      title="Lay the parts flat and nest them on the smallest plate on the shelf"
    >
      <Icon name="layers" className="h-3.5 w-3.5" />
      Auto Layout
    </button>
  );
  const layoutDialog =
    layoutOpen &&
    createPortal(
      // The window sits outside the card in the page, but React still hands its clicks to the card.
      <div onClick={stop} onDoubleClick={stop}>
        {isPrinter(batch.machine) ? (
          <PlatesWindow groupId={batch.id} name={title || machineName || ""} onClose={() => setLayoutOpen(false)} />
        ) : (
          <BatchLayoutDialog groupId={batch.id} name={[machineName, material].filter(Boolean).join(" · ")} machine={batch.machine} open onClose={() => setLayoutOpen(false)} />
        )}
      </div>,
      document.body,
    );
  // A factory's pack downloads as one zip; a printer's as each part's own file, nothing to unzip
  // (Harel, 2026-11-04).
  const downloadButtons = work?.loose ? null : cart ? (
    cart.button
  ) : pack && areaOfMachine(batch.machine) === "print" ? (
    downloads.length > 0 && (
      <>
        {/* The plates ready to slice, for the printers standing here (PlatesWindow). */}
        {edit && isPrinter(batch.machine) && (
          <button className="overlay-btn" onClick={() => setLayoutOpen(true)} {...costHint(exportManyCost(downloads.length))} aria-label={`Print plates of ${what}`} title="Print plates, ready to slice">
            <Icon name="layers" />
          </button>
        )}
        <button className="overlay-btn" onClick={() => void downloadAll(downloads)} {...costHint(exportManyCost(downloads.length))} aria-label={`Download ${what}'s ${downloads.length} files`} title={`Download ${downloads.length} files`}>
          <Icon name="download" />
        </button>
      </>
    )
  ) : pack ? (
    downloads.length > 0 && (
      <button
        className="overlay-btn"
        onClick={() => void downloadPack(batch, worksFactory)}
        {...costHint(exportManyCost(members.length))}
        aria-label={`Download ${what}'s ${members.length} parts as a zip`}
        title={`All ${members.length} parts in one zip, named with each part's quantity`}
      >
        <Icon name="download" />
      </button>
    )
  ) : (
    <>
      <BatchDownloadMenu batch={batch} members={members} what={what} onLayout={() => setLayoutOpen(true)} />
      {!open && batch.gcode && (
        <a
          className={`overlay-btn ${gcodeOld(batch) ? "!bg-red-600 !text-white" : ""}`}
          href={`/api/files/${batch.gcode.id}?download=1`}
          onClick={(e) => askOldGcode(e, batch)}
          aria-label={`Download G-code ${batch.gcode.filename}`}
          title={gcodeOld(batch) ?? `G-code: ${batch.gcode.filename}`}
        >
          <Icon name="gcode" />
        </a>
      )}
    </>
  );
  const deleteButton = (
    <button
      className={`press shrink-0 ${TEXT_BTN}`}
      onClick={async () => {
        // A sheet taken for a batch nobody started goes back with it, unless they untick it.
        let putBack = question === "putBack";
        const stays = cart ? "Its parts stay on the Order List." : "Its parts stay on the BOM with their status.";
        const body = putBack ? (
          <div className="space-y-3">
            <p>{stays}</p>
            <label className="flex min-h-9 items-center gap-2 font-semibold text-fg">
              <input type="checkbox" defaultChecked onChange={(e) => (putBack = e.target.checked)} className="h-5 w-5 accent-sky-500" />
              Put the sheet back
            </label>
          </div>
        ) : stays;
        const yes = await askConfirm({ title: `Delete ${what}?`, body, confirm: "Delete", danger: true });
        if (!yes) return;
        if (cart) cart.onDelete();
        else
          startTransition(async () => {
            const r = await safeAction(() => deleteGroup(batch.id, putBack));
            if (r.error) toast(r.error, true);
          });
      }}
    >
      {cart ? "Delete cart" : pack ? "Delete pack" : "Delete fab"}
    </button>
  );
  // In Work only on your own batch: a tap in a colleague's took their part out of what they're cutting.
  const canTakeApart = edit && (!work || (!work.loose && mine));
  const removePart = async (p: CardPart) => {
    const yes = await askConfirm({ title: `Take ${partTitle(p)} out of the ${pack ? "pack" : "batch"}?`, body: "It stays on the BOM with its status.", confirm: "Take out" });
    if (!yes) return;
    startTransition(async () => {
      const r = await safeAction(() => removeFromGroup(batch.id, p.id));
      if (r.error) toast(r.error, true);
    });
  };
  const removeButton = (p: CardPart) =>
    canTakeApart && (
      <button className={`press self-start ${TEXT_BTN}`} onClick={() => (cart ? cart.onRemove(p.id) : void removePart(p))}>
        {cart ? "Remove from cart" : pack ? "Remove from pack" : "Remove from batch"}
      </button>
    );

  // The strip under the batch's row: its actions, then its parts (cards, or rows in the List view).
  const radius = list ? 16 : 12; // the card's corners (rounded-2xl rows, rounded-xl cards)
  const joined = open && tab;
  // Your own batch, open: the whole shape (card, neck, strip) takes the sky outline and glow, not
  // just the card, so the glow isn't cut off at the join (Harel, 2026-11-04). Each piece's glow is
  // clipped where it meets the next.
  const edge = mine ? "rgb(56 189 248)" : "var(--color-accent)";
  const glow = "0 0 22px 4px rgba(56,189,248,0.4)";
  // The open card's outline, open on the side the strip is on. Each side on its own: React warns
  // when a shorthand and its parts swap on rerender.
  const openEdges = {
    borderTopColor: edge,
    borderLeftColor: edge,
    borderRightColor: side ? "transparent" : edge,
    borderBottomColor: side ? edge : "transparent",
  };
  const topRadii = !joined
    ? { tl: radius, tr: radius }
    : side
      ? { tl: 0, tr: radius }
      : { tl: tab.left < radius ? 0 : radius, tr: tab.left + tab.width > tab.strip - radius ? 0 : radius };
  // Sideways, a strip no taller than the card meets it with a square bottom corner too.
  const bottomLeft = joined && side && tab.stripHeight < tab.top + tab.height + radius ? 0 : radius;
  const panel = mounted && (
    <div
      ref={panelRef}
      data-batch-panel={side ? "side" : ""}
      onClick={stop}
      style={{
        gridColumn: place?.column ?? "1 / -1",
        gridRow: place?.row,
        // Below the card it unfolds downwards; beside it, it slides out of the card to the right and
        // folds back into it (Harel, 2026-11-07), its height with it, so the rows below don't jump once
        // it's gone (2026-12-26). The clip leaves room for the glow and the neck on its left.
        ...(side
          ? { gridTemplateRows: shown ? "1fr" : "0fr", clipPath: shown ? "inset(-40px -40px -40px -40px)" : "inset(-40px 100% -40px -40px)" }
          : { gridTemplateRows: shown ? "1fr" : "0fr", ...(!shown && { marginBottom: 0 }) }),
      }}
      className="relative grid cursor-default transition-[grid-template-rows,margin-bottom,clip-path] duration-200 ease-out motion-reduce:transition-none"
    >
      {/* The strip's glow, outside its clipped fold. */}
      {joined && mine && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0"
          // Sideways it stops at the card, or it would shine on the card's edge.
          style={{ boxShadow: glow, borderRadius: `${topRadii.tl}px ${topRadii.tr}px ${radius}px ${bottomLeft}px`, ...(side && { clipPath: "inset(-40px -40px -40px 0)" }) }}
        />
      )}
      {/* The neck: the card's sides carried down across a gap left to the strip. The open card
          reaches down to the strip itself (`reach`), so normally there's none and no seam shows.
          Sideways, it carries the card's top and bottom across the column gap. */}
      {joined && side && tab.gapX > 0.5 && (
        <span
          aria-hidden
          className="pointer-events-none absolute border-y-2 bg-surface"
          style={{
            left: -tab.gapX,
            width: tab.gapX + 2,
            top: tab.top,
            height: tab.height,
            backgroundColor: batchTint?.backgroundColor,
            borderColor: edge,
            ...(mine && { boxShadow: glow, clipPath: "inset(-40px 0)" }),
          }}
        />
      )}
      {joined && !side && tab.gap > 0.5 && (
        <span
          aria-hidden
          className="pointer-events-none absolute border-x-2 bg-surface"
          style={{
            left: tab.left,
            width: tab.width,
            top: -tab.gap,
            height: tab.gap + 2,
            backgroundColor: batchTint?.backgroundColor,
            borderColor: edge,
            ...(mine && { boxShadow: glow, clipPath: "inset(0 -40px)" }),
          }}
        />
      )}
      <div className="min-h-0 overflow-hidden">
        <div
          style={{
            ...batchTint,
            // Each corner on its own: React warns when a shorthand and its parts swap on rerender.
            borderTopLeftRadius: topRadii.tl,
            borderTopRightRadius: topRadii.tr,
            borderBottomLeftRadius: bottomLeft,
            borderBottomRightRadius: radius,
            ...(joined && {
              borderColor: edge,
              // The top edge is cut where the neck comes in (sideways, the left edge beside the
              // card); a corner under the card goes square.
              maskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
              maskSize: side ? `100% 100%, 2px ${Math.max(tab.height - 4, 0)}px` : `100% 100%, ${tab.width - 4}px 2px`,
              maskPosition: side ? `0 0, 0 ${tab.top + 2}px` : `0 0, ${tab.left + 2}px 0`,
              maskRepeat: "no-repeat",
              maskComposite: "exclude",
            }),
          }}
          // Beside the card, at least as tall as it, so the two outlines meet.
          className={`space-y-3 border-2 border-accent/60 bg-surface p-3 ${side ? "h-full" : ""}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            {(!pack || title) && (
              <span className={`min-w-0 truncate text-sm font-semibold ${textColor ? "" : "text-fg"}`} style={textColor ? { color: textColor } : undefined}>
                {pack ? title : material}
                {!pack && machineName && ` · ${machineName}`}
              </span>
            )}
            {!pack && !work?.loose && (
              <>
                {autoLayoutButton}
                <GcodeRow batch={batch} />
                {/* Only in the open batch, so every card is the same height (Harel, 2026-12-25). */}
                {askButton}
              </>
            )}
            {pack && !cart && <SentButton pack={batch} ask={batch.sent?.ask ?? null} />}
            {canTakeApart && <span className="ml-auto">{deleteButton}</span>}
          </div>
          {pack && !cart && batch.sent && <SentList pack={batch} view={batch.sent} />}
          {warn}
          {onAsk && edit && batch.stock && <BatchStockLines batch={batch} info={batch.stock} onAsk={onAsk} />}
          <div className={list ? "list-stack" : "card-grid"} style={list ? { zoom: 1 } : undefined}>
            {/* A part is never wider than the batch's own card, even when one column fills the strip. */}
            {members.map((p) => (
              <div key={p.id} className="flex min-w-0 flex-col gap-1" style={!list && tab ? { maxWidth: tab.width } : undefined}>
                {card(p, { batch, members })}
                {removeButton(p)}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );

  if (list) {
    // The List view: one row (collage, material · machine, the day it was made, who makes it,
    // status, downloads, chevron); a click opens the strip below it. A batch's row has a heavier
    // outline than a part's, so the two don't run together in the list.
    const small = members.slice(0, 4);
    return (
      <>
      <div ref={ref} data-batch-card={batch.id} {...dropProps} draggable={draggable} onDragStart={dragStart} className="min-w-0" style={open ? { marginBottom: 0 } : undefined}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={open}
          onClick={toggle}
          onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && toggle()}
          style={{
            ...cardTint,
            ...(mine && { boxShadow: "0 0 0 2px rgba(56,189,248,0.75), 0 0 18px 3px rgba(56,189,248,0.35)" }),
            // Open, the row reaches down to its strip (the grid's gap is its own padding), so card
            // and strip meet with no seam (Harel, 2026-11-04).
            ...(open && !side && { ...openEdges, paddingBottom: "calc(0.625rem + var(--fab-gap))", clipPath: "inset(-40px -40px 0 -40px)" }),
            // Sideways, it opens on its right, into the strip beside it.
            ...(open && side && { ...openEdges, clipPath: "inset(-40px 0 -40px -40px)" }),
            ...(open && mine && { boxShadow: glow }),
          }}
          className={`${arrival ? "arrival-halo" : ""} flex min-w-0 cursor-pointer items-center gap-3 rounded-2xl border-2 border-line-strong bg-surface py-2.5 pr-2.5 pl-3 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06),0_2px_8px_rgba(0,0,0,0.25)] transition-all duration-150 hover:border-sky-400/50 active:not-[:has(:is(button,a,input,select,textarea,[role=dialog]):active)]:scale-[0.99] ${open ? (side ? "rounded-r-none" : "rounded-b-none") : ""} ${over ? "ring-2 ring-accent" : ""}`}
        >
          <span className="grid h-14 w-14 shrink-0 gap-px overflow-hidden rounded-xl bg-white" style={collageGrid(small.length)}>
            {small.map((p) => (
              <span key={p.id} className="flex min-h-0 min-w-0 items-center justify-center bg-white">
                {p.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                  <img src={p.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" />
                ) : (
                  <Icon name="box" className="h-4 w-4 text-slate-400" />
                )}
              </span>
            ))}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="relative flex min-w-0 items-baseline gap-2">
              <CutName outer="flex-1" className={`text-sm font-semibold ${textColor ? "" : "text-fg"}`} box={NAME_BOX} style={textColor ? { color: textColor } : undefined}>
                {pack ? (title ?? `${members.length} part${members.length === 1 ? "" : "s"}`) : material}
                {!pack && machineName && ` · ${machineName}`}
              </CutName>
              <span onClick={stop}>
                <BatchDate at={batch.createdAt} />
              </span>
            </span>
            {warn}
            {/* The downloads share this line, so machine and material get the row's full width. Only
                the controls keep their clicks: the rest of the row opens the batch. */}
            <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
              {!pack && <span className="min-w-0 max-w-40">{userBox}</span>}
              {printerBox && <span onClick={stop}>{printerBox}</span>}
              {buildButton}
              {cart && <span onClick={stop}>{cart.delivery}</span>}
              {cart?.subtotal}
              <span onClick={stop}>{statusMenu}</span>
              {prioritySelect && <span onClick={stop}>{prioritySelect}</span>}
              {statusDate}
              <span className="ml-auto flex shrink-0 items-center gap-1" onClick={stop}>
                {downloadButtons}
              </span>
            </span>
          </span>
          <Chevron open={open} small />
        </div>
        {layoutDialog}
        {buildDialog}
      </div>
      {panel}
      </>
    );
  }

  // The card looks the same open or closed (outlined while its strip is open below).
  return (
    <>
    <div
      ref={ref}
      data-batch-card={batch.id}
      data-arrival={arrival ? "" : undefined}
      {...dropProps}
      draggable={draggable}
      onDragStart={dragStart}
      onClick={toggle}
      style={{
        ...cardTint,
        ...(mine && { boxShadow: "0 0 0 2px rgba(56,189,248,0.75), 0 0 22px 4px rgba(56,189,248,0.4)" }),
        // Open, the card reaches down to its strip (the grid's gap is its own padding), so card
        // and strip meet with no seam (Harel, 2026-11-04).
        ...(open && !side && { ...openEdges, marginBottom: 0, paddingBottom: "var(--fab-gap)", clipPath: "inset(-40px -40px 0 -40px)" }),
        // As tall as the strip beside it, so their outlines run on in one line.
        ...(open && side && { ...openEdges, alignSelf: "stretch", clipPath: "inset(-40px 0 -40px -40px)" }),
        ...(open && mine && { boxShadow: glow }),
      }}
      className={`card-interactive flex cursor-pointer flex-col text-sm ${work ? "" : "self-start"} ${open ? (side ? "rounded-r-none" : "rounded-b-none") : ""} ${over ? "ring-2 ring-accent" : ""}`}
    >
      {/* Open: a second pixel inside the card's own border, so its outline is as strong as the strip's. */}
      {open && (
        <span
          aria-hidden
          className={`pointer-events-none absolute inset-0 z-10 border ${side ? "rounded-l-[11px] border-r-0" : "rounded-t-[11px] border-b-0"}`}
          style={{ borderColor: edge }}
        />
      )}
      {work?.sent && <StrikeLine />}
      <div className={`flex flex-col ${work ? "flex-1" : ""}`}>
        <div className={`relative w-full shrink-0 ${work?.sent ? DIM_BUT_UNDO : ""}`}>
          <button
            aria-expanded={open}
            aria-label={open ? `Close ${what}` : `Open ${what}`}
            className="thumb-well grid aspect-[4/3] w-full gap-px overflow-hidden"
            style={collageGrid(thumbs.length)}
          >
            {thumbs.map((p) => (
              <span key={p.id} className="flex min-h-0 items-center justify-center bg-well">
                {p.thumbUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                  <img src={p.thumbUrl} alt="" loading="lazy" className={`thumb-edge h-full w-full object-contain ${thumbs.length === 1 ? "p-3" : "p-1.5"}`} />
                ) : (
                  // A cart's part with no picture shows its vendor, not a name scraped off the shop's page (audit, 2026-11-20: "open prime modal").
                  <span className="px-1 text-center text-[0.625rem] text-subtle">{cart ? title : partTitle(p)}</span>
                )}
              </span>
            ))}
          </button>
          <div className="pointer-events-none absolute inset-x-2 top-2 flex items-start gap-1.5">
            {(!pack || cart || printerBox) && (
              <span className="pointer-events-auto min-w-0" onClick={stop}>
                {cart ? cart.delivery : printerBox || userBox}
              </span>
            )}
            {/* In Work the day only matters once it's done (Harel, 2026-12-31). */}
            {(!work || stage === "finished") && (
              <span className="pointer-events-auto ml-auto" onClick={stop}>
                <BatchDate at={batch.createdAt} overlay />
              </span>
            )}
            {work && stage !== "finished" && statusDate}
          </div>
          {!work && !buildButton && !changed && !again && statusDate && <span className="pointer-events-none absolute right-2 bottom-2 z-10 flex w-1/2">{statusDate}</span>}
          {/* On the picture's bottom only in Work (Harel, 2026-12-27); never dimmed, so a batch sent on can be called back. */}
          {work && (
            <span data-undo="" className="absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-4rem)] min-w-0 [&_*]:min-w-0" onClick={stop}>
              {statusMenu}
            </span>
          )}
          {work && (
            <span className="absolute right-2 bottom-2 z-10 flex items-center gap-1.5" onClick={stop}>
              {downloadButtons}
            </span>
          )}
          {buildButton && <span className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex">{buildButton}</span>}
          {came && came.came < came.of && (
            <span className="pointer-events-none absolute bottom-2 left-2 rounded-full bg-surface/90 px-2 py-0.5 text-[0.6875rem] font-bold text-fg tabular-nums shadow-sm">{`${came.came} of ${came.of} came`}</span>
          )}
          {/* A part in it changed after release: open the batch for its Changed tag and Update (Harel, 2026-12-22). */}
          {/* A part QA sent back: open the batch for its notes (Harel, 2026-12-22). */}
          {/* On a phone the pills are a red strip along the top edge, so the picture stays clear
              (Harel, 2026-12-31); the open batch says which part and why. */}
          {(changed || members.some(isSentBack)) && (
            <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-1.5 bg-red-600 shadow-[0_0_8px_1px_rgba(220,38,38,0.5)] sm:hidden" />
          )}
          {(changed || again) && (
            <span className={`pointer-events-none absolute inset-x-0 flex flex-wrap justify-center gap-1 max-sm:sr-only ${work || build ? "bottom-12" : came ? "bottom-9" : "bottom-2"}`}>
              {changed && (
                <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[0.6875rem] font-bold tracking-wide text-white uppercase shadow-[0_0_10px_2px_rgba(220,38,38,0.45)]" title="A part in this batch changed after it was released">
                  Changed
                </span>
              )}
              {again && (
                <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[0.6875rem] font-bold tracking-wide text-white uppercase" title="QA sent back a part in this batch: open the batch for its notes">
                  {members.some(isSecondary) ? "Secondary production" : "QA failed"}
                </span>
              )}
            </span>
          )}
        </div>
        {cart ? (
          // A cart: its vendor a little bigger, then its order status and the cart button on one row.
          <div className="flex min-w-0 flex-col gap-2 p-3">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-base font-bold text-fg">{title}</span>
              {cart.subtotal}
            </span>
            <div className="flex min-w-0 items-center gap-2" onClick={stop}>
              <span className="min-w-0 flex-1">{cart.status}</span>
              <span className="shrink-0">{cart.button}</span>
            </div>
          </div>
        ) : (
        <div className={`flex min-w-0 flex-1 flex-col gap-2 p-3 ${work?.sent ? DIM_BUT_UNDO : ""}`}>
          {(!pack || title) && (
            <div className="relative flex min-w-0 items-baseline gap-2">
              <CutName outer="flex-1" className={`text-sm font-semibold ${textColor ? "" : "text-fg"}`} box={NAME_BOX} style={textColor ? { color: textColor } : undefined}>
                {pack ? title : material}
                {!pack && machineName && ` · ${machineName}`}
              </CutName>
              {work?.pieces && (
                <span dir="ltr" className="shrink-0 font-mono text-xs font-bold text-fg tabular-nums" title="Made of the amount">
                  {work.pieces.made}/{work.pieces.of}
                </span>
              )}
            </div>
          )}
          {warn}
          {/* Which parts, always in words: a pale plate's picture on the pale well can look blank. */}
          {work?.sentBack ? (
            <div dir="auto" translate="no" className="-mt-1.5 min-w-0 truncate text-xs font-semibold text-bad" title={work.sentBack}>
              {work.sentBack}
            </div>
          ) : members.length === 1 ? (
            // One part: its name opens in full too. Of several, a press opens the batch, which lists them.
            <div className="relative -mt-1.5 min-w-0">
              <CutName className={`text-xs text-fg-2 ${work?.sent ? "line-through" : ""}`} box={NAME_BOX} title={partTitle(members[0])}>
                <bdi translate="no">{partTitle(members[0])}</bdi>
              </CutName>
            </div>
          ) : members.length > 0 && (
            <div dir="auto" className={`-mt-1.5 min-w-0 truncate text-xs text-fg-2 ${work?.sent ? "line-through" : ""}`} title={members.map(partTitle).join(", ")}>
              {partNames(members)}
            </div>
          )}
          {/* Only the controls keep their clicks: the rest of the card opens the batch. */}
          {!work && (
            <div className="flex flex-wrap items-center gap-2">
              {/* A pack's button keeps room for its word: an open pack's priority goes to the next line. */}
              <span onClick={stop} className={pack ? "min-w-0 grow basis-28" : undefined}>{statusMenu}</span>
              {prioritySelect}
              <span className="ml-auto flex items-center gap-1.5" onClick={stop}>
                {downloadButtons}
              </span>
            </div>
          )}
          {layoutDialog}
          {buildDialog}
          {work?.action && <div data-undo="" className="mt-auto" onClick={stop}>{work.action}</div>}
        </div>
        )}
      </div>
    </div>
    {panel}
    </>
  );
}

// Each part's file in its machine's format.
const machineFiles = (members: CardPart[]) =>
  members.flatMap((p) => {
    const f = cadFormat(p);
    return f ? [`/api/parts/${p.id}/export?format=${f}${p.fabView ? "&fab=1" : ""}`] : [];
  });

// Every download of a Shop Fab batch in one menu, on its card in Plan and in Work.
export function BatchDownloadMenu({ batch, members, what, onLayout }: { batch: Batch; members: CardPart[]; what: string; onLayout: () => void }) {
  const downloads = machineFiles(members);
  // All STEP is every part's STEP, laser parts too (Harel, 2026-11-19); a sheet metal part on a
  // machine that takes flat STEPs gets its flat pattern.
  const steps = members.flatMap((p) => {
    const f = cadFormat(p);
    return f ? [`/api/parts/${p.id}/export?format=${f === "STEP_FLAT" ? "STEP_FLAT" : "STEP"}${p.fabView ? "&fab=1" : ""}`] : [];
  });
  // A machine that takes neither STEP nor DXF (Bending: Parasolid) keeps its own "All <format>".
  const otherFormats = [...new Set(members.map(cadFormat).filter((f) => f && !["STEP", "STEP_FLAT", "DXF", "DXF_FLAT"].includes(f)))];
  const otherFormat = otherFormats.length === 1 ? exportLabel(otherFormats[0]!) : otherFormats.length > 1 ? "machine files" : null;
  // A laser batch (or one whose parts all cut from flat DXFs) downloads them as one zip.
  const dxfZip =batch.machine === "laser" || (members.length > 0 && members.every((p) => ["DXF", "DXF_FLAT"].includes(cadFormat(p) ?? "")));
  const stickers = stickerIds(members);
  // One download icon; items that don't apply are left out (Harel, 2026-11-19).
  return (
    <Popover
    align="right"
    hideCaret
    width={240}
    triggerClassName="overlay-btn active:scale-[0.98]"
    trigger={
      <>
        <Icon name="download" />
        <span className="sr-only">{`Download ${what}`}</span>
      </>
    }
  >
    {(close) => {
      const pick = (run: () => unknown) => () => {
        close();
        void run();
      };
      return (
        <div className="space-y-0.5 text-sm">
          <button type="button" className={MENU_ITEM} onClick={pick(onLayout)} title="Lay the parts flat and nest them on the smallest plate on the shelf">
            <span className="font-medium text-fg">Layout</span>
            <span className="text-[0.6875rem] text-subtle">Auto Layout</span>
          </button>
          {batch.onshapeLayoutUrl && (
            <button
              type="button"
              className={MENU_ITEM}
              onClick={pick(() => downloadExport(`/api/groups/${batch.id}/onshape-layout/step`, "POST"))}
              {...costHint(CALL_COSTS.layoutStep)}
              title="The batch's Onshape layout assembly as one STEP file"
            >
              <span className="font-medium text-fg">Layout STEP</span>
              {batch.onshapeLayoutOld && <span className="text-[0.6875rem] font-bold text-bad">Out of date</span>}
            </button>
          )}
          {steps.length > 0 && (
            <button type="button" className={MENU_ITEM} onClick={pick(() => downloadAll(steps))} {...costHint(exportManyCost(steps.length))} title={`Every part's STEP, ${steps.length} files`}>
              <span className="font-medium text-fg">All STEP</span>
              <span className="text-[0.6875rem] text-subtle tabular-nums">{steps.length} {steps.length === 1 ? "file" : "files"}</span>
            </button>
          )}
          {otherFormat && (
            <button type="button" className={MENU_ITEM} onClick={pick(() => downloadAll(downloads))} {...costHint(exportManyCost(downloads.length))} title={`Each part in its machine's format, ${downloads.length} files`}>
              <span className="font-medium text-fg">All {otherFormat}</span>
              <span className="text-[0.6875rem] text-subtle tabular-nums">{downloads.length} {downloads.length === 1 ? "file" : "files"}</span>
            </button>
          )}
          {batch.machine === "laser" && (
            <button type="button" className={MENU_ITEM} onClick={pick(() => downloadExport(`/api/groups/${batch.id}/layout-dxf`))} title="The whole sheet as one DXF: every copy where Auto Layout put it">
              <span className="font-medium text-fg">Layout DXF</span>
            </button>
          )}
          {dxfZip && downloads.length > 0 && (
            <button type="button" className={MENU_ITEM} onClick={pick(() => downloadExport(`/api/groups/${batch.id}/dxf`))} title="All flat DXFs in one zip, named with each part's quantity">
              <span className="font-medium text-fg">All DXF</span>
              <span className="text-[0.6875rem] text-subtle">zip</span>
            </button>
          )}
          {stickers.length > 0 && (
            <button type="button" className={MENU_ITEM} onClick={pick(() => printStickers({ kind: "part", ids: stickers }))} title="Print a sticker with a QR code for every part">
              <span className="font-medium text-fg">Stickers</span>
              <span className="text-[0.6875rem] text-subtle tabular-nums">{stickers.length} {stickers.length === 1 ? "part" : "parts"}</span>
            </button>
          )}
        </div>
      );
    }}
  </Popover>
  );
}

// G-code made before a part of the batch changed for the shop: red, and asked about before it is
// downloaded (2026-12-25). Null while it's up to date.
function gcodeOld(batch: Batch): string | null {
  const [first, ...more] = batch.gcode?.olderThan ?? [];
  if (!first) return null;
  return more.length ? `Older than ${first} and ${more.length} more` : `Older than ${first}`;
}
function askOldGcode(e: React.MouseEvent<HTMLAnchorElement>, batch: Batch) {
  const old = gcodeOld(batch);
  if (!old) return;
  e.preventDefault();
  const { href } = e.currentTarget;
  void askConfirm({ title: "Download the old G-code?", body: `${old}: it cuts the shape or amount from before the change.`, confirm: "Download", danger: true }).then((yes) => yes && window.location.assign(href));
}

// An open batch's G-code: Upload G-code, or the file with Replace and Remove. Uploading moves the
// batch's parts that haven't started to Gcoded.
export function GcodeRow({ batch }: { batch: Batch }) {
  const old = gcodeOld(batch);
  const work = useCan("work");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (task: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    setError(await task().catch(notSavedMessage)); // a dropped connection mustn't leave it busy
    setBusy(false);
  };
  const btn = "press rounded-md border border-line-strong px-2 py-1 text-xs font-semibold text-fg-2 hover:border-accent hover:text-accent disabled:opacity-50 pointer-coarse:min-h-10 pointer-coarse:px-3";
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void run(() => upload({ kind: "group", id: batch.id }, "gcode", file));
        }}
      />
      {batch.gcode ? (
        <>
          <a href={`/api/files/${batch.gcode.id}?download=1`} onClick={(e) => askOldGcode(e, batch)} className={`flex min-w-0 items-center gap-1 font-medium pointer-coarse:min-h-10 ${old ? "text-bad" : "text-fg hover:text-accent"}`} title={batch.gcode.filename}>
            <Icon name="gcode" className="h-4 w-4 shrink-0" />
            <span className="truncate">{batch.gcode.filename}</span>
          </a>
          {old && <span className="font-semibold text-bad">{old}</span>}
          {work && <><button className={btn} disabled={busy} onClick={() => input.current?.click()}>
            {busy ? "Uploading…" : "Replace"}
          </button>
          <button
            className={`${btn} hover:border-rose-500 hover:text-rose-700 dark:hover:text-rose-300`}
            disabled={busy}
            onClick={async () => {
              if (await askConfirm({ title: "Remove the G-code from this batch?", confirm: "Remove", danger: true })) void run(async () => (await removeBatchGcode(batch.id)).error ?? null);
            }}
          >
            Remove
          </button></>}
        </>
      ) : !work ? null : (
        <button className={`${btn} flex items-center gap-1`} disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="gcode" className="h-4 w-4" />
          {busy ? "Uploading…" : "Upload G-code"}
        </button>
      )}
      {error && <span className="text-bad">{error}</span>}
    </div>
  );
}

// The day a batch was made, alone in its corner (no "Created" beside it). On the collage it sits on
// a frosted pill like the maker's, so it reads over any picture.
export function BatchDate({ at, overlay = false }: { at: string; overlay?: boolean }) {
  return (
    <PressDate at={at} says="Made on" className={`text-muted ${overlay ? "rounded-full border border-line-strong bg-surface/90 px-2 py-0.5 shadow-sm backdrop-blur-md" : ""}`} />
  );
}

// "29/12"; a press says what happened then and at what hour (Harel, 2027-01-02).
function PressDate({ at, says, label, className, style }: { at: string; says: string; label?: string; className: string; style?: React.CSSProperties }) {
  return (
    <Popover
      hideCaret
      align="right"
      width={196}
      panelClassName="px-3 py-2"
      triggerClassName="shrink-0 pointer-coarse:-my-2 pointer-coarse:py-2"
      trigger={
        <span title={says} className={`text-[0.6875rem] leading-4 font-semibold whitespace-nowrap tabular-nums ${className}`} style={style}>
          <LocalTime at={at} style="slash" />
        </span>
      }
    >
      {() => (
        <div className="text-center text-sm">
          <div className="text-muted">
            <span>{says}</span>
            {label && (
              <>
                {" "}
                <b className="font-semibold text-fg">{label}</b>
              </>
            )}
          </div>
          <div className="font-semibold text-fg tabular-nums">
            <LocalTime at={at} style="slashTime" />
          </div>
        </div>
      )}
    </Popover>
  );
}

const latest = (times: (Date | string | null | undefined)[]) => {
  const n = Math.max(0, ...times.map((t) => (t ? new Date(t).getTime() : 0)));
  return n ? new Date(n).toISOString() : null;
};

// The day a batch came to its status, in that status's colour. It takes only the room its row has left:
// when the date doesn't fit it wraps below this one-line box, which hides it.
function StatusDate({ at, status, label }: { at: string; status: string; label: string }) {
  const color = getStatus(status)?.color ?? "#cbd5e1";
  return (
    <span className="pointer-events-auto flex h-5 min-w-0 flex-1 basis-0 flex-wrap items-center justify-end overflow-hidden" onClick={(e) => e.stopPropagation()}>
      <span aria-hidden className="h-5 w-0" />
      <PressDate at={at} says="Moved to" label={label} className="rounded-full px-2 py-0.5 shadow-sm" style={{ background: color, color: textOn(color) }} />
    </span>
  );
}

// One file after another: each export can take a while the first time, so they are spaced out.
// One file after another; stops at the first part Onshape can't export (its reason shows as a
// toast), since the rest would most likely fail the same way.
export async function downloadAll(urls: string[]) {
  for (const [i, url] of urls.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 1500));
    const file = await prepareExport(url);
    if (!file) return;
    if (file.filename) {
      const a = document.createElement("a");
      a.href = file.href;
      a.download = file.filename;
      a.click();
      continue;
    }
    // A hidden frame per file, so the browser doesn't stop a run of downloads.
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.src = file.href;
    document.body.appendChild(frame);
    setTimeout(() => frame.remove(), 120_000);
  }
}

// Delete fab / Remove from batch: quiet words in the strip, but a full finger's height on a phone.
const TEXT_BTN = "inline-flex items-center rounded-md text-xs text-subtle hover:text-rose-700 dark:hover:text-rose-300 pointer-coarse:min-h-10 pointer-coarse:px-2";

// A batch's parts in one line: "A", "A, B", or "A, B +3 more".
function partNames(parts: CardPart[]): string {
  const names = parts.map(partTitle);
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
}

// A row in the batch's download menu: 36px under a finger.
const MENU_ITEM = "press flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-left hover:bg-raised active:scale-[0.98] pointer-coarse:min-h-9";
