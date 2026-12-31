"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { lendAgainAction, removeLentItem, returnLentItems, setLentPhotoAction } from "@/app/(app)/inventory/lending/actions";
import { collageGrid, placeOf, type Place } from "@/components/fab/collage";
import { useCan } from "@/components/shell/ModeContext";
import { Dialog } from "@/components/Dialog";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { tint } from "@/components/ui/statusTint";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import type { Lend, MemberOption } from "@/lib/data/lends";
import { formatStock } from "@/lib/inventory/stock";
import { safeAction } from "@/lib/safeAction";
import { useInventoryPopup } from "../InventoryPopup";
import { usePhotoPicker } from "../photo";
import { dayLabel, useToday } from "./dates";
import { afterGiveBack } from "./giveBack";
import { LendWindow } from "./LendWindow";
import { lendMessage } from "./share";
import { he } from "@/components/shell/Hebrew";

// One item on a lend as the page shows it.
export type LendRow = { id: string; itemId: string | null; name: string; thumbUrl: string | null; count: number; sheet: boolean; returnedAt: string | null };
export type LendView = Omit<Lend, "items"> & { rows: LendRow[]; contactName: string | null };

// The Lending page (Harel, 2026-12-04): a big Lend to team, then a card per lend still out, like a
// fab batch: its parts' collage, the team big, the day lent and the return date, a ✏ for the
// details (one per other use too, from Take's + Else: Harel, 2026-12-27). A tap opens it in place: each item with its Return, and a + that picks more from the
// shelf. Lends that came back fold at the bottom. Lend to us (Harel, 2026-12-17): what other teams
// lent us, on its own row of cards ("Borrowed from teams"), each item with its Give back.
export function LendingView({ lends, members, projects, openId }: { lends: LendView[]; members: MemberOption[]; projects: string[]; openId: string | null }) {
  const work = useCan("work");
  const [open, setOpen] = useState<string | null>(openId);
  const [editing, setEditing] = useState<LendView | null>(null);
  const out = lends.filter((l) => l.direction === "out" && l.rows.some((r) => !r.returnedAt));
  const borrowed = lends.filter((l) => l.direction === "in" && l.rows.some((r) => !r.returnedAt));
  const back = lends.filter((l) => !l.rows.some((r) => !r.returnedAt));
  const [backOpen, setBackOpen] = useState(() => !!openId && back.some((l) => l.id === openId));

  // A "lent" tag's link opens its lend and brings it into view.
  const [linked, setLinked] = useState(openId);
  if (linked !== openId) {
    setLinked(openId);
    if (openId) setOpen(openId);
    if (openId && back.some((l) => l.id === openId)) setBackOpen(true);
  }
  useEffect(() => {
    if (!openId) return;
    requestAnimationFrame(() => document.querySelector(`[data-lend="${CSS.escape(openId)}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }));
  }, [openId]);

  const grid = (list: LendView[]) => (
    // fab-grid: the open card reaches down into its strip (its own padding stands in for the row gap).
    <div className="card-grid fab-grid" style={{ "--card-min": "220px" } as React.CSSProperties}>
      {list.map((l) => (
        <LendCard key={l.id} lend={l} open={open === l.id} setOpen={(v) => setOpen((o) => (v ? l.id : o === l.id ? null : o))} onEdit={() => setEditing(l)} />
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      {work && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <Link
            href="/inventory/lending/pick"
            className="press flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl text-center leading-tight max-sm:flex-col max-sm:gap-1.5 bg-accent px-2 py-3 text-base font-bold sm:px-4 sm:py-4 text-white shadow-md hover:brightness-110 active:scale-[0.98] sm:text-2xl"
          >
            <Icon name="users" className="h-7 w-7 shrink-0" /> Lend to team
          </Link>
          <Link
            href="/inventory/lending/pick?to=us"
            className="press flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl text-center leading-tight max-sm:flex-col max-sm:gap-1.5 bg-amber-400 px-2 py-3 text-base font-bold sm:px-4 sm:py-4 text-amber-950 shadow-md hover:brightness-105 active:scale-[0.98] sm:text-2xl"
          >
            <Icon name="lend" className="h-7 w-7 shrink-0" /> Lend to us
          </Link>
          <Link
            href="/inventory/lending/pick?to=project"
            className="press flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl text-center leading-tight max-sm:flex-col max-sm:gap-1.5 bg-emerald-600 px-2 py-3 text-base font-bold sm:px-4 sm:py-4 text-white shadow-md hover:brightness-110 active:scale-[0.98] sm:text-2xl"
          >
            <Icon name="cube" className="h-7 w-7 shrink-0" /> Lend to project
          </Link>
        </div>
      )}

      {out.length ? (
        grid(out)
      ) : (
        <div className="panel p-6 text-sm text-muted">Nothing is lent out right now.</div>
      )}

      {borrowed.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-fg-2">Borrowed from teams</h2>
            <span className="rounded-full bg-amber-400 px-2 py-0.5 text-xs font-bold text-amber-950 tabular-nums">{borrowed.length}</span>
            <div className="h-px flex-1 bg-line" />
          </div>
          {grid(borrowed)}
        </section>
      )}

      {back.length > 0 && (
        <section className="space-y-3">
          <button type="button" onClick={() => setBackOpen((o) => !o)} aria-expanded={backOpen} className="press flex w-full items-center gap-3 text-left">
            <Chevron open={backOpen} small />
            <h2 className="text-base font-semibold text-fg-2">Returned</h2>
            <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold text-fg-2 tabular-nums">{back.length}</span>
            <div className="h-px flex-1 bg-line" />
          </button>
          {backOpen && grid(back)}
        </section>
      )}

      {editing && (
        <LendWindow
          mode="edit"
          lend={{ ...editing, out: editing.rows.filter((r) => !r.returnedAt).length }}
          direction={editing.direction}
          members={members}
          projects={editing.kind === "project" ? projects : undefined}
          onClose={() => setEditing(null)}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

type Tab = { left: number; width: number; top: number; height: number; gap: number; gapX: number; strip: number; stripHeight: number };
const PROJECT_GREEN = "#059669";
// Side by side, as the open card colours its sides one by one (React warns when both ways are mixed).
const sides = (c: string): React.CSSProperties => ({ borderTopColor: c, borderRightColor: c, borderBottomColor: c, borderLeftColor: c });
const PANEL_MS = 220; // BatchCard's fold

function LendCard({ lend, open, setOpen, onEdit }: { lend: LendView; open: boolean; setOpen: (open: boolean) => void; onEdit: () => void }) {
  const work = useCan("work");
  const today = useToday();
  const ref = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const outRows = lend.rows.filter((r) => !r.returnedAt);
  const isOut = outRows.length > 0;
  const shownRows = (isOut ? outRows : lend.rows).slice(0, 9);
  const parts = outRows.reduce((n, r) => n + r.count, 0);
  const overdue = isOut && !!lend.returnBy && !!today && lend.returnBy < today;
  const inward = lend.direction === "in";
  const use = lend.kind === "use"; // taken for something else, not a team (Harel, 2026-12-27)

  const project = lend.kind === "project"; // green (Harel, 2026-12-28)

  // Opens exactly as a fab batch does (BatchCard; Harel, 2026-12-04): the strip takes the grid row
  // under the card, or slides out beside it when the row has room, unfolding over 220 ms, and card
  // and strip share one outline. `tab`: where the card sits by the strip, px from its top left.
  const [place, setPlace] = useState<Place | null>(null);
  const side = !!place?.column;
  const [tab, setTab] = useState<Tab | null>(null);
  const placeNow = () =>
    setPlace((p) => {
      const next = placeOf(ref.current, lend.rows.length + (work ? 1 : 0));
      return p && next && p.row === next.row && p.column === next.column ? p : next;
    });
  const relayout = useEffectEvent(placeNow);
  const toggle = () => {
    if (!open) placeNow();
    setOpen(!open);
  };
  // The strip stays mounted while it folds shut: `shown` drives its height, `mounted` whether it's there.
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
  useEffect(() => {
    const grid = ref.current?.parentElement;
    if (!mounted || !grid) return;
    const measure = () => {
      relayout();
      const c = ref.current?.getBoundingClientRect();
      const s = panelRef.current?.getBoundingClientRect();
      if (!c || !s) return;
      const next: Tab = {
        left: c.left - s.left,
        width: c.width,
        gap: Math.max(s.top - c.bottom, 0),
        strip: s.width,
        top: c.top - s.top,
        height: c.height,
        gapX: Math.max(s.left - c.right, 0),
        stripHeight: s.height,
      };
      setTab((t) => (t && (Object.keys(next) as (keyof Tab)[]).every((k) => Math.abs(t[k] - next[k]) < 0.25) ? t : next));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    if (ref.current) observer.observe(ref.current);
    if (panelRef.current) observer.observe(panelRef.current);
    // The tap that opens it leaves the card pressed (scale 0.98) for its 150 ms way back, and rects
    // count that: measured then, the outline's join sat 2 px off (Harel, 2026-12-04). Again once it ends.
    const card = ref.current;
    const settled = (e: TransitionEvent) => e.propertyName === "transform" && measure();
    card?.addEventListener("transitionend", settled);
    return () => {
      observer.disconnect();
      card?.removeEventListener("transitionend", settled);
    };
  }, [mounted]);
  const closeOnOutside = useEffectEvent((e: MouseEvent) => {
    const t = e.target instanceof Element ? e.target : null;
    // Windows (the ✏, an item, a confirm) and controls that vanished with the click aren't "outside".
    if (!t?.isConnected || ref.current?.contains(t) || panelRef.current?.contains(t) || t.closest("[data-lend], [role=dialog], dialog")) return;
    setOpen(false);
  });
  useEffect(() => {
    if (!open) return;
    document.addEventListener("click", closeOnOutside);
    return () => document.removeEventListener("click", closeOnOutside);
  }, [open]);

  const R = 12; // the cards' corners (rounded-xl)
  const edge = project ? PROJECT_GREEN : "var(--color-accent)";
  const joined = open && tab;
  const cardStyle: React.CSSProperties = !open
    ? {}
    : side
      ? { borderTopColor: edge, borderLeftColor: edge, borderBottomColor: edge, borderRightColor: "transparent", clipPath: "inset(-40px 0 -40px -40px)" }
      : { borderTopColor: edge, borderLeftColor: edge, borderRightColor: edge, borderBottomColor: "transparent", marginBottom: 0, paddingBottom: "var(--fab-gap)", clipPath: "inset(-40px -40px 0 -40px)" };
  const topRadii = !joined ? { tl: R, tr: R } : side ? { tl: 0, tr: R } : { tl: tab.left < R ? 0 : R, tr: tab.left + tab.width > tab.strip - R ? 0 : R };
  // Sideways, a strip no taller than the card meets it with a square bottom corner too.
  const bottomLeft = joined && side && tab.stripHeight < tab.top + tab.height + R ? 0 : R;

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const panel = mounted && (
    <div
      ref={panelRef}
      data-batch-panel=""
      onClick={stop}
      style={{
        gridColumn: place?.column ?? "1 / -1",
        gridRow: place?.row,
        // Below the card it unfolds downwards; beside it, it slides out of the card to the right.
        ...(side
          ? { gridTemplateRows: "1fr", clipPath: shown ? "inset(-40px -40px -40px -40px)" : "inset(-40px 100% -40px -40px)" }
          : { gridTemplateRows: shown ? "1fr" : "0fr", ...(!shown && { marginBottom: 0 }) }),
      }}
      className="relative grid cursor-default transition-[grid-template-rows,margin-bottom,clip-path] duration-200 ease-out motion-reduce:transition-none"
    >
      {/* The neck: the card's edges carried across a gap left between them (normally none: the card
          reaches the strip). Sideways, its top and bottom across the column gap. */}
      {joined && side && tab.gapX > 0.5 && (
        <span aria-hidden className="pointer-events-none absolute border-y-2 bg-surface" style={{ left: -tab.gapX, width: tab.gapX + 2, top: tab.top, height: tab.height, borderColor: edge }} />
      )}
      {joined && !side && tab.gap > 0.5 && (
        <span aria-hidden className="pointer-events-none absolute border-x-2 bg-surface" style={{ left: tab.left, width: tab.width, top: -tab.gap, height: tab.gap + 2, borderColor: edge }} />
      )}
      <div className="min-h-0 overflow-hidden">
        <div
          style={{
            borderTopLeftRadius: topRadii.tl,
            borderTopRightRadius: topRadii.tr,
            borderBottomLeftRadius: bottomLeft,
            borderBottomRightRadius: R,
            ...(joined && {
              borderColor: edge,
              // The edge is cut where the card comes in (its bottom, or its right side beside it).
              maskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
              maskSize: side ? `100% 100%, 2px ${Math.max(tab.height - 4, 0)}px` : `100% 100%, ${Math.max(tab.width - 4, 0)}px 2px`,
              maskPosition: side ? `0 0, 0 ${tab.top + 2}px` : `0 0, ${tab.left + 2}px 0`,
              maskRepeat: "no-repeat",
              maskComposite: "exclude",
            }),
          }}
          // Sideways it's at least the card's height, so the outline never stops short of it.
          className={`space-y-3 border-2 border-accent/60 bg-surface p-3 ${side ? "h-full" : ""}`}
        >
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <LendDetails lend={lend} />
            </div>
            <ShareLend lend={lend} />
          </div>
          <div className="card-grid" style={{ "--card-min": "150px" } as React.CSSProperties}>
            {lend.rows.map((r) => (
              <LentTile key={r.id} lendId={lend.id} row={r} inward={inward} />
            ))}
            {work && (
              <Link
                href={`/inventory/lending/pick?lend=${lend.id}`}
                aria-label={inward ? `More borrowed from ${lend.team}` : `Lend more to ${lend.team}`}
                title={inward ? "More they lent us" : "Pick more from the shelf"}
                className="press flex min-h-40 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line-strong text-muted hover:border-accent hover:text-accent active:scale-[0.98]"
              >
                <span className="text-4xl leading-none font-bold">+</span>
                <span className="text-xs font-semibold">Add items</span>
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div
        ref={ref}
        data-lend={lend.id}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={`${open ? "Close" : "Open"} the ${inward ? "borrow from" : "lend to"} ${lend.team}`}
        onClick={toggle}
        onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && toggle()}
        style={project ? { backgroundColor: tint(PROJECT_GREEN)!.backgroundColor, ...(!open && !overdue && sides(String(tint(PROJECT_GREEN)!.borderColor))), ...cardStyle } : cardStyle}
        className={`card-interactive relative flex cursor-pointer flex-col self-start text-sm ${open ? (side ? "rounded-r-none" : "rounded-b-none") : overdue ? "border-rose-400/70" : ""}`}
      >
        {/* Open: a second pixel inside the card's own border, so its outline is as strong as the strip's. */}
        {open && (
          <span
            aria-hidden
            className={`pointer-events-none absolute inset-0 z-10 border ${side ? "rounded-l-[11px] border-r-0" : "rounded-t-[11px] border-b-0"}`}
            style={{ borderColor: edge }}
          />
        )}
        <div className="thumb-well grid aspect-[4/3] w-full gap-px overflow-hidden rounded-t-[inherit]" style={collageGrid(Math.max(shownRows.length, 1))}>
          {shownRows.map((r) => (
            <span key={r.id} className="flex min-h-0 items-center justify-center bg-well">
              {r.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                <img src={r.thumbUrl} alt="" loading="lazy" className={`thumb-edge h-full w-full object-contain ${shownRows.length === 1 ? "p-3" : "p-1.5"} ${isOut ? "" : "opacity-60"}`} />
              ) : (
                <span className="px-1 text-center text-[0.625rem] text-subtle">{r.name}</span>
              )}
            </span>
          ))}
        </div>
        {work && (
          <button
            type="button"
            onClick={(e) => {
              stop(e);
              onEdit();
            }}
            aria-label={`Edit the ${inward ? "borrow from" : "lend to"} ${lend.team}`}
            title="Team, dates, note and contact"
            className="press absolute top-2 right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/90 text-fg-2 shadow-sm backdrop-blur-md hover:text-accent active:scale-[0.98] pointer-coarse:h-10 pointer-coarse:w-10"
          >
            <Icon name="pencil" className="h-4 w-4" />
          </button>
        )}
        <div className="flex min-w-0 flex-col gap-1 p-3">
          <span dir="auto" translate="no" className="display min-w-0 truncate text-2xl leading-tight font-bold text-fg" title={lend.team}>
            {lend.team}
          </span>
          <span className="text-xs text-fg-2">
            {inward && <span className="mr-1 rounded-full bg-amber-400 px-1.5 py-px text-[0.625rem] font-bold text-amber-950 uppercase">Lent to us</span>}
            {use && <span className="mr-1 rounded-full bg-sky-600 px-1.5 py-px text-[0.625rem] font-bold text-white uppercase">In use</span>}
            {project && <span className="mr-1 rounded-full bg-emerald-600 px-1.5 py-px text-[0.625rem] font-bold text-white uppercase">Project</span>}
            {inward ? "Came" : use ? "Taken" : "Lent"} <span className="font-semibold tabular-nums">{dayLabel(lend.lentOn)}</span>
            {lend.returnBy && (
              <>
                {" · "}
                <span className={overdue ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>
                  {inward ? "Give back by " : overdue ? "Overdue since " : "Back by "}
                  <span className="font-semibold tabular-nums">{dayLabel(lend.returnBy)}</span>
                </span>
              </>
            )}
          </span>
          <span className="text-xs text-muted">
            {isOut ? (
              // One text each, so Hebrew mode finds them.
              <span className="tabular-nums">
                <span>{outRows.length === 1 ? "1 item" : `${outRows.length} items`}</span> · <span>{`${formatStock(parts, false)} part${parts === 1 ? "" : "s"} ${inward ? "here" : "out"}`}</span>
              </span>
            ) : inward ? (
              "All given back"
            ) : (
              "All returned"
            )}
          </span>
        </div>
      </div>
      {panel}
    </>
  );
}

// Share: the lend as a short message (lendMessage), through the phone's share sheet so it goes
// straight to WhatsApp, else copied (Harel, 2026-12-31).
function ShareLend({ lend }: { lend: LendView }) {
  const share = async () => {
    const text = lendMessage(lend, dayLabel, he);
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast("Copied. Paste it in WhatsApp.");
      }
    } catch {
      // Closed without sending.
    }
  };
  return (
    <button type="button" className="btn min-h-9 shrink-0 gap-1.5 px-3 active:scale-[0.98] pointer-coarse:min-h-11" onClick={() => void share()} title="Send a summary of this lend">
      <Icon name="share" className="h-4 w-4" />
      Share
    </button>
  );
}

// The open lend's contact and note, over its items.
function LendDetails({ lend }: { lend: LendView }) {
  if (!lend.contactName && !lend.note) return null;
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-1 text-sm">
      {lend.contactName && (
        <span className="text-fg-2">
          <span className="text-muted">In contact: </span>
          <span className="font-semibold">{lend.contactName}</span>
        </span>
      )}
      {lend.note && (
        <span dir="auto" translate="no" className="min-w-0 flex-1 whitespace-pre-wrap text-fg-2">
          <Icon name="note" className="mr-1 inline h-3.5 w-3.5 text-muted" />
          {lend.note}
        </span>
      )}
    </div>
  );
}

// One lent item: its picture and name (they open the item's window; a custom part has neither), how
// many went and its Return. Once returned: the day it came back and Back to lent, which takes it
// off the shelf onto the lend again (Harel, 2026-12-04).
// On a borrow (`inward`): Give back takes it off the shelf, Back to borrowed puts it on again.
function LentTile({ lendId, row, inward }: { lendId: string; row: LendRow; inward: boolean }) {
  const work = useCan("work");
  const discard = useCan("discard");
  const { openItem } = useInventoryPopup();
  const [busy, startTransition] = useTransition();
  const back = !!row.returnedAt;
  const run = (task: () => Promise<{ error?: string }>) =>
    startTransition(async () => {
      const r = await safeAction(task);
      if (r.error) toast(r.error, true);
    });
  // A custom part's picture: tapping it adds one (or changes it) from a file or the phone's gallery.
  const [preview, setPreview] = useState<string | null>(null);
  const picker = usePhotoPicker((p) => {
    setPreview(p.preview);
    run(async () => {
      const r = await setLentPhotoAction(lendId, row.id, p.key);
      if (r.error) setPreview(null);
      return r;
    });
  });
  const custom = !row.itemId;
  const picture = preview ?? row.thumbUrl;
  // Return opens a window asking how many (Harel, 2026-12-17): starts at all of it; whole pieces
  // only, so sheets (cut into parts) always come back whole. `typing` null = the window is shut.
  const verb = inward ? "Give back" : "Return";
  const partial = !row.sheet && row.count > 1;
  const [typing, setAmount] = useState<string | null>(null);
  const amount = typing ?? String(row.count);
  const typed = Math.min(Math.floor(Number(amount)), row.count);
  const ok = !partial || typed >= 1;
  const open = row.itemId ? () => openItem(row.itemId!) : work ? picker.upload : undefined;
  // The × takes it off the lend altogether (Harel, 2026-12-04); still out, it goes back on the shelf.
  const remove = async () => {
    const yes = await askConfirm({
      title: `Remove ${row.name} from the ${inward ? "borrow" : "lend"}?`,
      body:
        back || !row.itemId
          ? `It leaves this ${inward ? "borrow" : "lend"}'s list.`
          : inward
            ? `Its ${formatStock(row.count, row.sheet)} come${row.count === 1 ? "s" : ""} off the shelf.`
            : `Its ${formatStock(row.count, row.sheet)} go${row.count === 1 ? "es" : ""} back on the shelf.`,
      confirm: "Remove",
      danger: true,
    });
    if (yes) run(() => removeLentItem(lendId, row.id));
  };
  return (
    <div className="relative flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface text-sm">
      {work && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          aria-label={`Remove ${row.name} from the lend`}
          title="Remove from the lend"
          className="press absolute top-1.5 right-1.5 z-10 flex h-8 w-8 items-center justify-center rounded-full border border-line bg-surface/90 text-fg-2 shadow-sm backdrop-blur-md hover:text-rose-500 active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9"
        >
          <Icon name="close" className="h-3.5 w-3.5" />
        </button>
      )}
      {custom && picker.inputs}
      <button
        type="button"
        onClick={open}
        disabled={!open || picker.busy}
        className={`thumb-well relative flex aspect-[4/3] items-center justify-center ${back ? "opacity-60" : ""}`}
        aria-label={custom ? (picture ? `Change ${row.name}'s picture` : `Add a picture of ${row.name}`) : `Open ${row.name}`}
        title={custom ? (picture ? "Change the picture" : "Add a picture") : undefined}
      >
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={picture} alt="" loading="lazy" className="h-full w-full object-contain p-2" />
        ) : custom && work ? (
          <span className="flex flex-col items-center gap-1 text-subtle">
            <Icon name="image" className="h-7 w-7" />
            <span className="text-xs font-semibold">{picker.busy ? "Uploading…" : "Add picture"}</span>
          </span>
        ) : (
          <Icon name="box" className="h-8 w-8 text-subtle" />
        )}
        {custom && <span className="absolute top-2 left-2 rounded-full bg-[#111318]/80 px-2 py-0.5 text-[0.6875rem] font-semibold text-white">Custom</span>}
        <span className="absolute right-2 bottom-2 rounded-full bg-[#111318]/80 px-2 py-0.5 font-mono text-xs font-semibold text-white tabular-nums">×{formatStock(row.count, row.sheet)}</span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-2">
        {picker.error && <span className="text-xs text-rose-600 dark:text-rose-400">{picker.error}</span>}
        <button type="button" dir="auto" onClick={custom ? undefined : open} disabled={custom || !open} className={`line-clamp-2 text-left font-semibold break-words text-fg enabled:hover:text-accent ${back ? "opacity-60" : ""}`} title={row.name}>
          {row.name}
        </button>
        {back ? (
          <>
            <span className="mt-auto text-xs text-muted">
              {inward ? "Given back" : "Returned"} <span className="tabular-nums">{dayLabel(row.returnedAt!.slice(0, 10))}</span>
            </span>
            {work && (
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => lendAgainAction(lendId, row.id))}
                className="btn min-h-10 w-full justify-center active:scale-[0.98]"
                title={inward ? "We have it again: put it back on the shelf" : "It went back to the team: take it off the shelf again"}
              >
                <Icon name="redo" className="h-4 w-4" /> {inward ? "Back to borrowed" : "Back to lent"}
              </button>
            )}
          </>
        ) : work ? (
          <>
            <button type="button" disabled={busy} onClick={() => setAmount(String(row.count))} className="btn mt-auto min-h-10 w-full justify-center active:scale-[0.98]">
              <Icon name="undo" className="h-4 w-4" /> {verb}
            </button>
            <Dialog open={typing !== null} onClose={() => setAmount(null)} title={`${verb} ${row.name}`}>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!ok) return;
                  // Less than all of it: only that many come back, the rest stays out.
                  const n = partial && typed < row.count ? typed : undefined;
                  setAmount(null);
                  startTransition(async () => {
                    const r = await safeAction(() => returnLentItems(lendId, row.id, n));
                    if (r.error) return toast(r.error, true);
                    if (inward) await afterGiveBack(r, discard);
                  });
                }}
              >
                {partial ? (
                  <label className="flex flex-wrap items-center gap-2 text-sm text-fg-2">
                    How many?
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={row.count}
                      step={1}
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      onFocus={(e) => e.target.select()}
                      autoFocus
                      className="input min-h-10 w-20 text-center tabular-nums"
                    />
                    <span className="tabular-nums">of {row.count} {inward ? "borrowed" : "lent"}</span>
                  </label>
                ) : (
                  <p className="text-sm text-fg-2">{inward ? `It comes off the shelf, back to the team.` : `It goes back on the shelf.`}</p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" className="btn min-h-10" onClick={() => setAmount(null)}>
                    Cancel
                  </button>
                  <button type="submit" disabled={!ok} className="btn-primary min-h-10">
                    {verb}
                    {partial && typed >= 1 ? ` ${typed}` : ""}
                  </button>
                </div>
              </form>
            </Dialog>
          </>
        ) : null}
      </div>
    </div>
  );
}
