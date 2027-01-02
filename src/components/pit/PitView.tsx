"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { addPitTeamTools, closePitEvent, deletePitEvent, editPitEvent, tickPitLine } from "@/app/(app)/pit/actions";
import { dayLabel } from "@/components/inventory/lending/dates";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { usePermissions } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { PopupMenu } from "@/components/ui/PopupMenu";
import { Segmented } from "@/components/ui/Segmented";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { TOOL_SECTIONS } from "@/config/pitTools";
import type { PitEvent, PitLine } from "@/lib/data/pit";
import { STAGES, type PitList, type PitTick, type Stage } from "@/lib/pit/stages";
import { atStage, bySection, finds, keyOf, nextLeft, ticked, typed, type PitRobot } from "@/lib/pit/view";
import { safeAction } from "@/lib/safeAction";
import { EventWindow } from "./EventWindow";
import { LineWindow, refOf } from "./LineWindow";
import { PasteWindow } from "./PasteWindow";
import { PitRow } from "./PitRow";
import { PitScan } from "./PitScan";
import { PrintSheet } from "./PrintSheet";

// Tailwind's xl, where the sections stand in two columns.
const WIDE = "(min-width: 80rem)";
const isWide = () => window.matchMedia(WIDE).matches;
const onWide = (changed: () => void) => {
  const m = window.matchMedia(WIDE);
  m.addEventListener("change", changed);
  return () => m.removeEventListener("change", changed);
};

// What others packed meanwhile: a small word every 20 s, and the page is read again only when it moved. Not
// while a window is open or a tick is saving.
function useOthers(eventId: string | null, word: string | null, busy: boolean) {
  const router = useRouter();
  const now = useRef({ word, busy });
  useEffect(() => {
    now.current = { word, busy };
  });
  useEffect(() => {
    if (!eventId || word === null) return;
    const look = async () => {
      if (document.visibilityState !== "visible" || now.current.busy) return;
      const r = await fetch(`/api/pit/${eventId}/word`).catch(() => null);
      if (!r?.ok) return;
      const { word: fresh } = (await r.json()) as { word: string };
      if (!now.current.busy && fresh !== now.current.word) router.refresh();
    };
    const t = setInterval(look, 20_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the word it compares with is read from the ref
  }, [eventId, router]);
}

type Window = { kind: "line"; key: string } | { kind: "add" } | { kind: "paste" } | { kind: "event"; edit: boolean } | { kind: "print" } | { kind: "scan" } | null;

// The Pit page: an event's spares and tools, each line ticked packed, checked by a second person and
// back home. The lines are in sections; on a phone one is open at a time, and once it's all ticked the
// next one with something left opens (Harel, 2026-12-25). On a computer they start open and each folds (Harel, 2026-12-26). Any team member ticks and edits lines; admins start and close events.
export function PitView({ events, event, lines: saved, robots, noSpare = [], suggested, me, word = null }: { events: PitEvent[]; event: PitEvent | null; lines: PitLine[]; robots: PitRobot[]; noSpare?: { name: string; times: number; robotId: string; partId: string | null }[]; suggested: string | null; me: string | null; word?: string | null }) {
  const router = useRouter();
  const wide = useSyncExternalStore(onWide, isWide, () => false);
  const { canWork, canManage } = usePermissions();
  // Tools first when no spare is on the list or could be.
  const [list, setList] = useState<PitList>(saved.some((l) => l.list === "spares") || robots.some((r) => r.needs > 0) || !saved.length ? "spares" : "tools");
  const [stage, setStage] = useState<Stage>(event?.closed ? "back" : "packed");
  const [query, setQuery] = useState("");
  const [unfolded, setUnfolded] = useState(() => nextLeft(saved.filter((l) => l.list === list), stage));
  // Folded on a wide screen, where every section starts open.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState<Window>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [saving, start] = useTransition();
  useOthers(event && !event.closed ? event.id : null, word, saving || open !== null);
  // A tick shows at once and is dropped if the save fails.
  const [lines, showTick] = useOptimistic(saved, (all: PitLine[], t: { key: string; what: Stage; tick: PitTick | undefined }) => all.map((l) => (l.key === t.key ? { ...l, ticks: { ...l.ticks, [t.what]: t.tick } } : l)));

  const eventId = event?.id;
  const canEdit = canWork && !!event && !event.closed;
  const tick = useCallback(
    async (line: PitLine, what: Stage) => {
      const was = line.ticks[what];
      // Someone else's tick isn't undone by a stray tap.
      if (was?.by && was.by !== me && !(await askConfirm({ title: `Untick ${line.name}?`, body: `Ticked by ${was.by}.`, confirm: "Untick" }))) return;
      start(async () => {
        showTick({ key: line.key, what, tick: was ? undefined : { by: me, at: new Date().toISOString() } });
        const r = await safeAction(() => tickPitLine(eventId!, refOf(line), what, !was));
        if (r.error) toast(r.error, true);
      });
    },
    [eventId, me, showTick],
  );
  const openLine = useCallback((key: string) => setOpen({ kind: "line", key }), []);
  const close = useCallback(() => setOpen(null), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const of = useMemo(() => ({ spares: lines.filter((l) => l.list === "spares"), tools: lines.filter((l) => l.list === "tools") }), [lines]);
  const all = of[list];
  const here = useMemo(() => atStage(all, stage), [all, stage]);
  const q = query.trim();
  const shown = here.filter((l) => (!left || !l.ticks[stage]) && (!q || finds(l, q)));
  // A section's counts are of all its lines, whatever is shown.
  const whole = useMemo(() => new Map(bySection(here).map((s) => [keyOf(s.name), { total: s.lines.length, done: ticked(s.lines, stage) }])), [here, stage]);
  const own = all.filter((l) => !l.spare).map((l) => l.section);
  const groups = bySection(shown);
  // Two columns on a wide screen, split by the lines in them and not by height: folding a section never moves another across.
  const lengths = groups.map((s) => whole.get(keyOf(s.name))!.total + 1);
  const half = lengths.reduce((a, b) => a + b, 0) / 2;
  const cut = groups.findIndex((_, i) => lengths.slice(0, i + 1).reduce((a, b) => a + b, 0) >= half) + 1;
  const toggle = (key: string) => {
    if (!isWide()) return setUnfolded(unfolded === key ? null : key);
    const next = new Set(folded);
    if (!next.delete(key)) next.add(key);
    setFolded(next);
  };
  const sections = typed(list === "tools" ? [...TOOL_SECTIONS, ...own] : own);
  const pick = (to: PitList, at: Stage) => {
    setList(to);
    setStage(at);
    setQuery("");
    setUnfolded(nextLeft(atStage(of[to], at), at));
  };

  // The open section was just finished: the next one opens, after its last tick was seen. Only when
  // the ticks change, so a finished section opened to look at stays open.
  const unfoldedDone = unfolded !== null && whole.get(unfolded) ? whole.get(unfolded)!.done === whole.get(unfolded)!.total : false;
  const seen = useRef({ at: `${list} ${stage} ${unfolded}`, done: unfoldedDone });
  useEffect(() => {
    const at = `${list} ${stage} ${unfolded}`;
    const finished = seen.current.at === at && !seen.current.done && unfoldedDone;
    seen.current = { at, done: unfoldedDone };
    if (!finished || q || isWide()) return;
    const t = setTimeout(() => {
      const next = nextLeft(here, stage, unfolded!);
      setUnfolded(next);
      if (next !== null) requestAnimationFrame(() => document.getElementById(`pit-${next}`)?.scrollIntoView({ block: "nearest" }));
    }, 500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `here` changes with every tick; the timer reads it once
  }, [list, stage, unfolded, unfoldedDone, q]);

  const addTeam = () =>
    start(async () => {
      const r = await safeAction(() => addPitTeamTools(event!.id));
      if (r.error) return toast(r.error, true);
      setUnfolded(TOOL_SECTIONS[0]);
    });
  const boxes = typed(lines.map((l) => l.box));

  // Spares are set on another robot than the event's: say so, or they look lost (Harel, 2026-12-25).
  const elsewhere = event && !event.closed && list === "spares" && !of.spares.some((l) => l.spare) ? robots.filter((r) => r.needs > 0 && r.id !== event.robotId) : [];
  const takeRobot = (robotId: string) =>
    start(async () => {
      const r = await safeAction(() => editPitEvent(event!.id, { name: event!.name, startsOn: event!.startsOn, robotId }));
      if (r.error) toast(r.error, true);
    });

  const setClosed = async (closed: boolean) => {
    const missing = lines.filter((l) => l.ticks.packed && !l.ticks.back).length;
    if (closed) {
      const body = missing === 0 ? "The list becomes read only. An admin can open it again." : missing === 1 ? "1 packed line hasn't come back. The list becomes read only; an admin can open it again." : `${missing} packed lines haven't come back. The list becomes read only; an admin can open it again.`;
      if (!(await askConfirm({ title: `Close ${event!.name}?`, body, confirm: "Close event" }))) return;
    }
    start(async () => {
      const r = await safeAction(() => closePitEvent(event!.id, closed));
      if (r.error) toast(r.error, true);
    });
  };
  const remove = async () => {
    if (!(await askConfirm({ title: `Delete ${event!.name}?`, body: "Its whole list goes to Recently deleted for 30 days.", confirm: "Delete", danger: true }))) return;
    start(async () => {
      const r = await safeAction(() => deletePitEvent(event!.id));
      if (r.error) toast(r.error, true);
      else router.push("/pit");
    });
  };

  const line = open?.kind === "line" ? lines.find((l) => l.key === open.key) : undefined;
  const windows = (
    <>
      {event && (line || open?.kind === "add") && (
        <LineWindow
          key={line?.key ?? "new"}
          eventId={event.id}
          list={list}
          line={line ?? null}
          section={open?.kind === "add" ? unfolded : null}
          sections={sections}
          boxes={boxes}
          canEdit={canEdit}
          onClose={close}
        />
      )}
      {event && open?.kind === "paste" && <PasteWindow eventId={event.id} list={list} sections={sections} onClose={close} />}
      {open?.kind === "event" && (
        <EventWindow
          event={open.edit ? event : null}
          events={events}
          robots={robots}
          suggested={suggested}
          onClose={close}
          onDone={(id) => {
            close();
            if (id) router.push(`/pit/${id}`);
          }}
        />
      )}
      {event && open?.kind === "print" && <PrintSheet event={event} lines={lines} onDone={close} />}
      {event && canEdit && open?.kind === "scan" && <PitScan lines={lines} noneYet={stage === "back" ? "It wasn't packed." : null} stage={stage} onTick={(l, what) => void tick(l, what)} onClose={close} />}
    </>
  );

  if (!event)
    return (
      <div className="space-y-4">
        <h1 className="display text-3xl text-accent max-sm:pr-12">Pit</h1>
        <div className="panel max-w-xl space-y-3 p-5">
          <p className="text-sm text-fg-2">What goes to a competition: the robot&apos;s spares and the tools, ticked as they&apos;re packed, checked by a second person and back home.</p>
          {canManage ? (
            <button type="button" className="btn-primary min-h-11" onClick={() => setOpen({ kind: "event", edit: false })}>
              New event
            </button>
          ) : (
            <p className="text-sm text-muted">An admin starts the first event.</p>
          )}
        </div>
        {windows}
      </div>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="display text-3xl text-accent max-sm:pr-12">Pit</h1>
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-fg-2">
            {events.length > 1 ? (
              <select aria-label="Event" className="input w-auto max-w-64" value={event.id} onChange={(e) => router.push(`/pit/${e.target.value}`)}>
                {(events.some((e) => e.id === event.id) ? events : [event, ...events]).map((e) => (
                  <option key={e.id} value={e.id} translate="no">
                    {e.name}
                  </option>
                ))}
              </select>
            ) : (
              <span translate="no" className="font-semibold">
                {event.name}
              </span>
            )}
            {event.startsOn && <span className="text-muted">{dayLabel(event.startsOn, true)}</span>}
            {event.robotName && (
              <span translate="no" className="text-muted">
                {event.robotName}
              </span>
            )}
            {event.closed && <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold text-muted">Closed</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button type="button" className="btn" onClick={() => setOpen({ kind: "scan" })} title="Scan things one after another to tick them">
              <Icon name="scan" className="h-4 w-4" /> Scan
            </button>
          )}
          <button type="button" className="btn" onClick={() => setOpen({ kind: "print" })}>
            <Icon name="printer" className="h-4 w-4" /> Print
          </button>
          {(canEdit || canManage) && (
            <button
              type="button"
              className="btn px-2"
              aria-label="More"
              aria-haspopup="menu"
              onClick={(e) => {
                const box = e.currentTarget.getBoundingClientRect();
                setMenu({ x: box.right - 224, y: box.bottom + 4 });
              }}
            >
              <Icon name="more" className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="List"
          value={list}
          onChange={(v) => pick(v, stage)}
          options={[
            { value: "spares", label: `Spares ${ticked(of.spares, stage)}/${atStage(of.spares, stage).length}` },
            { value: "tools", label: `Tools ${ticked(of.tools, stage)}/${atStage(of.tools, stage).length}` },
          ]}
        />
        <Segmented label="Tick" value={stage} onChange={(v) => pick(list, v)} options={STAGES.map((s) => ({ value: s.key, label: s.label }))} />
        <button type="button" aria-pressed={left} onClick={() => setLeft(!left)} className={`btn ${left ? "border-accent! bg-accent/15! text-accent! dark:text-white!" : ""}`}>
          Only what&apos;s left
        </button>
        {here.length > 12 && <input type="search" className="input min-w-0 flex-1 sm:max-w-64" dir="auto" aria-label="Search the list" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />}
      </div>

      {elsewhere.length > 0 && (
        <div className="panel space-y-2 border-amber-400/70! p-4">
          <p className="text-sm font-semibold text-fg">{event.robotName ? `${event.robotName} has no parts that need spares.` : "This event has no robot, so no spares join the list."}</p>
          {elsewhere.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="text-fg-2">{r.needs === 1 ? `1 part of ${r.name} needs spares` : `${r.needs} parts of ${r.name} need spares`}</span>
              {canManage && (
                <button type="button" className="btn-primary" onClick={() => takeRobot(r.id)}>
                  {`Use ${r.name}`}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {shown.length === 0 && !elsewhere.length && <p className="panel p-5 text-sm text-muted">{q ? "Nothing found." : here.length ? "Nothing left here." : all.length ? "Nothing was packed from this list." : list === "spares" ? "No spares yet. Set them on a part's Quantity line, or add one here." : "No tools yet."}</p>}
      {canEdit && list === "tools" && all.length === 0 && (
        <button type="button" className="btn-primary min-h-11" onClick={addTeam}>
          Add the team&apos;s tool list
        </button>
      )}
      <div className="space-y-4 xl:grid xl:grid-cols-2 xl:items-start xl:gap-4 xl:space-y-0">
        {[groups.slice(0, cut), groups.slice(cut)].map((column, i) => (
        <div key={i} className="space-y-4 empty:hidden">
        {column.map((s) => {
          const key = keyOf(s.name);
          const { total, done } = whole.get(key)!;
          const isOpen = !!q || unfolded === key;
          const isOpenWide = !!q || !folded.has(key);
          return (
            <section key={key} id={`pit-${key}`} className="panel scroll-mt-32 overflow-hidden border-muted/50!">
              <div className="flex items-center gap-2 bg-raised pr-1 pl-3">
                <h2 className="min-w-0 flex-1">
                  <button type="button" aria-expanded={wide ? isOpenWide : isOpen} onClick={() => toggle(key)} className="press flex min-h-12 w-full items-center gap-2 pr-2 text-left">
                    <Icon name="chevron" className={`h-4 w-4 shrink-0 text-muted transition-transform duration-150 ${isOpen ? "rotate-90" : ""} ${isOpenWide ? "xl:rotate-90" : "xl:rotate-0"}`} />
                    <span dir="auto" className="min-w-0 truncate text-sm font-semibold text-fg">
                      {s.name === null ? "Other" : <span translate="no">{s.name}</span>}
                    </span>
                    <span translate="no" className={`ml-auto shrink-0 text-sm tabular-nums ${done === total ? "font-semibold text-ok" : "text-muted"}`}>
                      {done === total && "✓ "}
                      {done}/{total}
                    </span>
                  </button>
                </h2>
                {STAGES.map((st) => (
                  <span key={st.key} className={`hidden w-20 shrink-0 text-center text-[0.6875rem] font-medium text-muted ${isOpen ? "sm:block" : ""} ${isOpenWide ? "xl:block" : "xl:hidden"}`}>
                    {st.label}
                  </span>
                ))}
                <span className={`hidden w-9 shrink-0 ${isOpen ? "sm:block" : ""} ${isOpenWide ? "xl:block" : "xl:hidden"}`} />
              </div>
              <ul className={`border-t border-muted/50 ${isOpen ? "" : "hidden"} ${isOpenWide ? "xl:block" : "xl:hidden"}`}>
                {s.lines.map((l) => (
                  <PitRow key={l.key} line={l} stage={stage} canTick={canEdit} onOpen={openLine} onTick={tick} />
                ))}
              </ul>
            </section>
          );
        })}
        </div>
        ))}
      </div>
      {/* What broke this season says what to bring one more of. */}
      {list === "spares" && !event.closed && noSpare.length > 0 && (
        <section className="panel space-y-1 p-4">
          <h2 className="text-sm font-semibold text-fg">Broke this season, no spare left</h2>
          {noSpare.map((p) => (
            <Link
              key={`${p.robotId}:${p.name}`}
              href={`/robots/${p.robotId}/issues`}
              onClick={(e) => {
                if (!p.partId || e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                void openPartWindow(p.partId);
              }}
              className="press flex min-h-9 items-center justify-between gap-3 text-sm hover:text-accent active:scale-[0.98]"
            >
              <span dir="auto" translate="no" className="min-w-0 truncate font-semibold">{p.name}</span>
              <span className="shrink-0 text-muted tabular-nums">{p.times === 1 ? "Broke once" : `Broke ${p.times} times`}</span>
            </Link>
          ))}
        </section>
      )}

      {menu && (
        <PopupMenu
          {...menu}
          label="More"
          onClose={closeMenu}
          groups={[
            canEdit ? [{ label: list === "spares" ? "Add a spare" : "Add a tool", run: () => setOpen({ kind: "add" }) }, { label: "Paste from a sheet", run: () => setOpen({ kind: "paste" }) }] : [],
            canManage
              ? [
                  { label: "New event", run: () => setOpen({ kind: "event", edit: false }) },
                  { label: "Edit event", run: () => setOpen({ kind: "event", edit: true }) },
                  { label: event.closed ? "Open again" : "Close event", run: () => void setClosed(!event.closed) },
                  { label: "Delete event", run: () => void remove() },
                ]
              : [],
          ]}
        />
      )}
      {windows}
    </div>
  );
}
