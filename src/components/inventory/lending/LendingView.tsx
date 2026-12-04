"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { returnLentItems } from "@/app/(app)/inventory/lending/actions";
import { collageGrid, placeOf, type Place } from "@/components/fab/collage";
import { useCan } from "@/components/shell/ModeContext";
import { Chevron } from "@/components/ui/Chevron";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import type { Lend, MemberOption } from "@/lib/data/lends";
import { formatStock } from "@/lib/inventory/stock";
import { safeAction } from "@/lib/safeAction";
import { useInventoryPopup } from "../InventoryPopup";
import { dayLabel, useToday } from "./dates";
import { LendWindow } from "./LendWindow";

// One item on a lend as the page shows it.
export type LendRow = { id: string; itemId: string; name: string; thumbUrl: string | null; count: number; sheet: boolean; returnedAt: string | null };
export type LendView = Omit<Lend, "items"> & { rows: LendRow[]; contactName: string | null };

// The Lending page (Harel, 2026-12-04): a big Lend to team, then a card per lend still out, like a
// fab batch: its parts' collage, the team big, the day lent and the return date, a ✏ for the
// details. A tap opens it in place: each item with its Return, and a + that picks more from the
// shelf. Lends that came back fold at the bottom.
export function LendingView({ lends, members, openId }: { lends: LendView[]; members: MemberOption[]; openId: string | null }) {
  const work = useCan("work");
  const [open, setOpen] = useState<string | null>(openId);
  const [editing, setEditing] = useState<LendView | null>(null);
  const out = lends.filter((l) => l.rows.some((r) => !r.returnedAt));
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
    <div className="card-grid" style={{ "--card-min": "220px" } as React.CSSProperties}>
      {list.map((l) => (
        <LendCard key={l.id} lend={l} open={open === l.id} onToggle={() => setOpen((o) => (o === l.id ? null : l.id))} onEdit={() => setEditing(l)} />
      ))}
    </div>
  );

  return (
    <div className="space-y-5">
      {work && (
        <Link
          href="/inventory/lending/pick"
          className="press flex min-h-16 w-full items-center justify-center gap-3 rounded-2xl bg-accent px-6 py-4 text-xl font-bold text-white shadow-md hover:brightness-110 active:scale-[0.98] sm:text-2xl"
        >
          <Icon name="users" className="h-7 w-7" /> Lend to team
        </Link>
      )}

      {out.length ? (
        grid(out)
      ) : (
        <div className="panel p-6 text-sm text-muted">Nothing is lent out right now.</div>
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
          members={members}
          onClose={() => setEditing(null)}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function LendCard({ lend, open, onToggle, onEdit }: { lend: LendView; open: boolean; onToggle: () => void; onEdit: () => void }) {
  const work = useCan("work");
  const today = useToday();
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const outRows = lend.rows.filter((r) => !r.returnedAt);
  const isOut = outRows.length > 0;
  const shown = (isOut ? outRows : lend.rows).slice(0, 9);
  const parts = outRows.reduce((n, r) => n + r.count, 0);
  const overdue = isOut && !!lend.returnBy && !!today && lend.returnBy < today;

  // The strip sits in the grid row under the card (or beside it when the row has room), like a fab
  // batch's, so the cards around it never move sideways.
  useEffect(() => {
    if (!open) return;
    const fit = () => setPlace(placeOf(ref.current, lend.rows.length + 1));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [open, lend.rows.length]);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <>
      <div
        ref={ref}
        data-lend={lend.id}
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={open ? `Close the lend to ${lend.team}` : `Open the lend to ${lend.team}`}
        onClick={onToggle}
        onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onToggle()}
        className={`card-interactive relative flex cursor-pointer flex-col self-start text-sm ${open ? "ring-2 ring-accent" : ""} ${overdue ? "border-rose-400/70" : ""}`}
      >
        <div className="thumb-well grid aspect-[4/3] w-full gap-px overflow-hidden rounded-t-[inherit]" style={collageGrid(Math.max(shown.length, 1))}>
          {shown.map((r) => (
            <span key={r.id} className="flex min-h-0 items-center justify-center bg-well">
              {r.thumbUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
                <img src={r.thumbUrl} alt="" loading="lazy" className={`thumb-edge h-full w-full object-contain ${shown.length === 1 ? "p-3" : "p-1.5"} ${isOut ? "" : "opacity-60"}`} />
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
            aria-label={`Edit the lend to ${lend.team}`}
            title="Team, dates, note and contact"
            className="press absolute top-2 right-2 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface/90 text-fg-2 shadow-sm backdrop-blur-md hover:text-accent active:scale-[0.98] pointer-coarse:h-10 pointer-coarse:w-10"
          >
            <Icon name="pencil" className="h-4 w-4" />
          </button>
        )}
        <div className="flex min-w-0 flex-col gap-1 p-3">
          <span dir="auto" className="display min-w-0 truncate text-2xl leading-tight font-bold text-fg" title={lend.team}>
            {lend.team}
          </span>
          <span className="text-xs text-fg-2">
            Lent <span className="font-semibold tabular-nums">{dayLabel(lend.lentOn)}</span>
            {lend.returnBy && (
              <>
                {" · "}
                <span className={overdue ? "font-semibold text-rose-600 dark:text-rose-400" : ""}>
                  {overdue ? "Overdue since " : "Back by "}
                  <span className="font-semibold tabular-nums">{dayLabel(lend.returnBy)}</span>
                </span>
              </>
            )}
          </span>
          <span className="text-xs text-muted">
            {isOut ? (
              <>
                <span className="font-mono tabular-nums">{outRows.length}</span> item{outRows.length === 1 ? "" : "s"} · <span className="font-mono tabular-nums">{formatStock(parts, false)}</span> part{parts === 1 ? "" : "s"} out
              </>
            ) : (
              "All returned"
            )}
          </span>
        </div>
      </div>
      {open && (
        <div
          data-batch-panel=""
          onClick={stop}
          style={{ gridColumn: place?.column ?? "1 / -1", gridRow: place?.row }}
          className="cursor-default space-y-3 rounded-xl border-2 border-accent/60 bg-surface p-3"
        >
          <LendDetails lend={lend} />
          <div className="card-grid" style={{ "--card-min": "150px" } as React.CSSProperties}>
            {lend.rows.map((r) => (
              <LentTile key={r.id} lendId={lend.id} row={r} />
            ))}
            {work && (
              <Link
                href={`/inventory/lending/pick?lend=${lend.id}`}
                aria-label={`Lend more to ${lend.team}`}
                title="Pick more from the shelf"
                className="press flex min-h-40 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line-strong text-muted hover:border-accent hover:text-accent active:scale-[0.98]"
              >
                <span className="text-4xl leading-none font-bold">+</span>
                <span className="text-xs font-semibold">Add items</span>
              </Link>
            )}
          </div>
        </div>
      )}
    </>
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
        <span dir="auto" className="min-w-0 flex-1 whitespace-pre-wrap text-fg-2">
          <Icon name="note" className="mr-1 inline h-3.5 w-3.5 text-muted" />
          {lend.note}
        </span>
      )}
    </div>
  );
}

// One lent item: its picture and name (they open the item's window), how many went and its Return.
function LentTile({ lendId, row }: { lendId: string; row: LendRow }) {
  const work = useCan("work");
  const { openItem } = useInventoryPopup();
  const [busy, startTransition] = useTransition();
  const back = !!row.returnedAt;
  const giveBack = () =>
    startTransition(async () => {
      const r = await safeAction(() => returnLentItems(lendId, row.id));
      if (r.error) toast(r.error, true);
    });
  return (
    <div className={`flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-surface text-sm ${back ? "opacity-60" : ""}`}>
      <button type="button" onClick={() => openItem(row.itemId)} className="thumb-well relative flex aspect-[4/3] items-center justify-center" aria-label={`Open ${row.name}`}>
        {row.thumbUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={row.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-2" />
        ) : (
          <Icon name="box" className="h-8 w-8 text-subtle" />
        )}
        <span className="absolute right-2 bottom-2 rounded-full bg-[#111318]/80 px-2 py-0.5 font-mono text-xs font-semibold text-white tabular-nums">×{formatStock(row.count, row.sheet)}</span>
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2 p-2">
        <button type="button" dir="auto" onClick={() => openItem(row.itemId)} className="line-clamp-2 text-left font-semibold break-words text-fg hover:text-accent" title={row.name}>
          {row.name}
        </button>
        {back ? (
          <span className="mt-auto text-xs text-muted">
            Returned <span className="tabular-nums">{dayLabel(row.returnedAt!.slice(0, 10))}</span>
          </span>
        ) : work ? (
          <button type="button" disabled={busy} onClick={giveBack} className="btn mt-auto min-h-10 w-full justify-center active:scale-[0.98]">
            <Icon name="undo" className="h-4 w-4" /> Return
          </button>
        ) : null}
      </div>
    </div>
  );
}
