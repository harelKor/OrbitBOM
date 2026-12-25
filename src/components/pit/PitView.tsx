"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useOptimistic, useState, useTransition } from "react";
import { closePitEvent, deletePitEvent, editPitEvent, tickPitLine } from "@/app/(app)/pit/actions";
import { dayLabel } from "@/components/inventory/lending/dates";
import { usePermissions } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { PopupMenu } from "@/components/ui/PopupMenu";
import { Segmented } from "@/components/ui/Segmented";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import type { PitEvent, PitLine } from "@/lib/data/pit";
import { STAGES, type PitList, type PitTick, type Stage } from "@/lib/pit/stages";
import { bySection, ticked, typed, type PitRobot } from "@/lib/pit/view";
import { safeAction } from "@/lib/safeAction";
import { EventWindow } from "./EventWindow";
import { LineWindow, refOf } from "./LineWindow";
import { PasteWindow } from "./PasteWindow";
import { PitRow } from "./PitRow";
import { PrintSheet } from "./PrintSheet";

type Window = { kind: "line"; key: string } | { kind: "add"; section: string | null } | { kind: "paste" } | { kind: "event"; edit: boolean } | { kind: "print" } | null;

// The Pit page: an event's spares and tools, each line ticked packed, checked by a second person and
// back home. Any team member ticks and edits lines; admins start and close events.
export function PitView({ events, event, lines: saved, robots, suggested, me }: { events: PitEvent[]; event: PitEvent | null; lines: PitLine[]; robots: PitRobot[]; suggested: string | null; me: string | null }) {
  const router = useRouter();
  const { canWork, canManage } = usePermissions();
  const [list, setList] = useState<PitList>("spares");
  const [stage, setStage] = useState<Stage>(event?.closed ? "back" : "packed");
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState<Window>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [, start] = useTransition();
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
  const here = of[list];
  const shown = left ? here.filter((l) => !l.ticks[stage]) : here;
  const sections = typed(here.filter((l) => !l.spare).map((l) => l.section));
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
          section={open?.kind === "add" ? open.section : null}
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
          onChange={setList}
          options={[
            { value: "spares", label: `Spares ${ticked(of.spares, stage)}/${of.spares.length}` },
            { value: "tools", label: `Tools ${ticked(of.tools, stage)}/${of.tools.length}` },
          ]}
        />
        <Segmented label="Tick" value={stage} onChange={setStage} options={STAGES.map((s) => ({ value: s.key, label: s.label }))} />
        <button type="button" aria-pressed={left} onClick={() => setLeft(!left)} className={`btn ${left ? "border-accent! bg-accent/15! text-accent! dark:text-white!" : ""}`}>
          Only what&apos;s left
        </button>
        {canEdit && (
          <button type="button" className="btn sm:ml-auto" onClick={() => setOpen({ kind: "add", section: null })}>
            {list === "spares" ? "+ Add a spare" : "+ Add a tool"}
          </button>
        )}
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
      {shown.length === 0 && !elsewhere.length && <p className="panel p-5 text-sm text-muted">{here.length ? "Nothing left here." : list === "spares" ? "No spares yet. Set them on a part's Quantity line, or add one here." : "No tools yet."}</p>}
      {bySection(shown).map((s) => (
        <section key={s.name ?? ""} className="panel overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line bg-raised/60 py-1.5 pr-1 pl-3">
            <h2 dir="auto" className="min-w-0 flex-1 truncate text-sm font-semibold text-fg">
              {s.name === null ? "Other" : <span translate="no">{s.name}</span>}
            </h2>
            {canEdit && s.name !== null && !s.lines.some((l) => l.spare) && (
              <button type="button" aria-label="Add a line here" title="Add a line here" className="press flex h-9 w-9 items-center justify-center rounded-md text-muted hover:bg-line hover:text-fg active:scale-[0.98]" onClick={() => setOpen({ kind: "add", section: s.name })}>
                +
              </button>
            )}
            {STAGES.map((st) => (
              <span key={st.key} className={`w-20 shrink-0 text-center text-[0.6875rem] font-medium text-muted ${st.key === stage ? "" : "hidden sm:block"}`}>
                {st.label}
              </span>
            ))}
          </div>
          <ul>
            {s.lines.map((l) => (
              <PitRow key={l.key} line={l} stage={stage} canTick={canEdit} onOpen={openLine} onTick={tick} />
            ))}
          </ul>
        </section>
      ))}
      {menu && (
        <PopupMenu
          {...menu}
          label="More"
          onClose={closeMenu}
          groups={[
            canEdit ? [{ label: "Paste from a sheet", run: () => setOpen({ kind: "paste" }) }] : [],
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
