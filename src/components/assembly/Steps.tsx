"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { approveAssemblySteps, deleteAssemblyStep, renameAssemblySub, reorderAssemblySteps, tickAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { freeJobs } from "@/lib/assembly/free";
import { copiesIn, holds, itemKey } from "@/lib/assembly/copies";
import { asksToTakeBack, clock, nextUp, shownDone, type OwnTick } from "@/lib/assembly/doing";
import { placeKey, subColor, systemColor, type Place } from "@/lib/assembly/groups";
import type { GuideOffer } from "@/lib/assembly/copyGuideSave";
import { hasJobs, inJob, jobOf, nextJob, type Job } from "@/lib/assembly/jobs";
import type { Opens } from "@/lib/assembly/opens";
import type { Readiness } from "@/lib/assembly/ready";
import { childOf, standsFor, stepKeys, stepTitle, wholeKeys, type Book } from "@/lib/assembly/view";
import { nextRows } from "@/lib/assembly/working";
import type { Live } from "@/lib/assembly/live";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";
import { StepNews, ToLook, useAsks, type Changes } from "./Asks";
import { CopiedToLook, CopyGuideOffer } from "./CopyGuide";
import { FetchButton } from "./FetchWindow";
import { FreeButton } from "./FreeWindow";
import { OnItButton, OnItName, useWorking, type Me } from "./OnIt";
import { useKeptWork } from "./apart/kept";
import { jobKey, JobName } from "./JobMap";
import { OpensList } from "./OpensList";
import type { ListTarget } from "./PartsList";
import { Progress } from "./Progress";
import { NextSteps, ReadySummary } from "./ReadyLine";
import { usePictures } from "./ShotStage";
import { ReaderStage, useReader } from "./Reader";
import { StepCard } from "./StepCard";
import { StepDots } from "./StepDots";
import type { EditorTarget } from "./StepEditor";
import { useWakeLock } from "./useWakeLock";

const NO_ASKS: never[] = [];
const cardOf = (id: string) => document.getElementById(`step-${id}`);

const PartsList = lazy(() => import("./PartsList").then((m) => ({ default: m.PartsList })));
const TakeApart = lazy(() => import("./apart/TakeApart").then((m) => ({ default: m.TakeApart })));
const StepEditor = lazy(() => import("./StepEditor").then((m) => ({ default: m.StepEditor })));

// The robot's, a system's or a sub-assembly's steps as cards down the page, read by scrolling like LEGO
// instructions (Harel, 2026-11-10 and again 2026-12-26: "not via buttons"). A card
// a step, with a film of it on top. Only the card nearest the middle of the screen is live
// 3D; the others show a still. Steps done when the page opened sit folded under Finished, ones
// ticked now stay where they are, and an arrow brings back the first one still to do.
export function Steps({
  robotId,
  robotName,
  book,
  data,
  page,
  onLive,
  recheck,
  ready,
  opens,
  place,
  jobs,
  job,
  reads,
  model,
  onReload,
  canEdit,
  canTick,
  onOpen,
  jump,
  me,
  offer,
  changes,
  onLooked,
}: {
  robotId: string;
  robotName: string;
  book: Book;
  data: AssemblyData;
  page: unknown; // the data as shown, a new object each time it changes (read again, or a tick put in)
  onLive: (l: Live) => void; // a press's answer: the rows it moved, into the page's data (lib/assembly/live.ts)
  recheck: () => void; // ask the server for the ticks now
  ready: Readiness; // what can be built now, and what the rest waits for
  opens: Opens[]; // what to do so more steps can be built (the robot's own column)
  place: Place;
  jobs: Job[]; // the system's (lib/assembly/jobs.ts)
  job: string | null; // only that job's steps of the system; null: all
  reads: boolean; // the steps are read beside one 3D that stays (Reader.tsx)
  model: ViewerModel | null | undefined;
  onReload?: () => void; // set when the model couldn't be fetched
  canEdit: boolean;
  canTick: boolean;
  onOpen: (p: Place | null, stepId?: string, job?: string | null) => void;
  jump: { key: string; n: number; step?: string } | null; // a part tapped in the whole view: go to that step, else its next one
  me?: Me;
  offer?: GuideOffer; // the pair's other robot has steps for this place, and it has none
  changes: Changes; // what CAD changed since the pictures, by step; for who writes steps
  onLooked: () => void; // one was looked at: ask again
}) {
  const lang = useLang();
  // A move shows at once, and only the last order of a quick row of presses is sent (AU-10).
  const [order, setOrder] = useState<string[] | null>(null);
  const served = useMemo(() => book.steps(place), [book, place]);
  const column = useMemo(() => inOrder(served, order), [served, order]);
  const list = useMemo(() => (job === null ? column : column.filter((s) => inJob(s, job))), [column, job]); // the ones shown
  if (order && column.every((s, i) => s === served[i])) setOrder(null); // the page has it now, or other steps
  const copies = useMemo(() => (model && canEdit ? copiesIn(model, place.systemId) : undefined), [model, canEdit, place.systemId]);
  const sys = place.systemId ? book.systems.find((s) => s.id === place.systemId) : undefined;
  const title = sys ? (place.sub ? book.subName(sys.id, place.sub) : sys.name) : robotName;
  // What this column's steps can stand for: the robot's systems, a system's sub-assemblies.
  const children = !sys
    ? book.systems.map((s, i) => ({ id: s.id, name: s.name, color: systemColor(i), place: { systemId: s.id, sub: null } as Place }))
    : place.sub
      ? []
      : sys.subs.map((x) => ({ id: x.code, name: x.name, color: subColor(x.code), place: { systemId: sys.id, sub: x.code } as Place }));
  const placed = new Set(column.flatMap((s) => (s.kind === "system" && s.systemRef ? [s.systemRef] : s.kind === "sub" && s.subRef ? [s.subRef] : [])));
  const unplaced = children.filter((c) => !placed.has(c.id));
  // What "+ … here" makes besides a plain step: a new sub-assembly in a system's column, a step for
  // a system not placed yet in the robot's (Harel, 2026-12-20: sub-assemblies are made as steps).
  const branchKind: EditorTarget["kind"] | null = place.sub ? null : sys ? "sub" : unplaced.length ? "system" : null;
  const branchLabel = branchKind === "sub" ? "Sub-assembly" : "System";

  // Claude's drafts (Harel, 2026-12-25): only CAD's page holds them, and each is approved here or deleted.
  const drafts = list.filter((s) => s.draft);
  // Ticks shown at once, before the server answers; after that the page's data has the answer (shownDone).
  const [ticks, setTicks] = useState<Record<string, OwnTick | undefined>>({});
  const isDone = (s: AssemblyStep) => (innerSteps(book, s) ? book.done(s) : shownDone(ticks[s.id], page, !!s.tick));
  const working = useWorking({ robotId, me, book, page, isDone, onLive, recheck });
  const others = (s: AssemblyStep) => {
    const w = working.who(s);
    return !!w && w.id !== me?.id;
  };
  // When this phone ticked a step: its own mis-tap goes back without a question.
  const tickedAt = useRef(new Map<string, number>());
  // A step whose parts aren't all here, or a tick that isn't this phone's own of a moment ago, is asked
  // about first (Harel, 2026-12-29).
  const sure = async (s: AssemblyStep, done: boolean) => {
    if (!done) {
      if (!asksToTakeBack(tickedAt.current.get(s.id), clock())) return true;
      const by = s.tick?.by;
      return askConfirm({ title: "Take the tick back?", body: by ? `${by} marked this step done. Its parts come out of the robot's count.` : "Its parts come out of the robot's count.", confirm: "Take back" });
    }
    const short = ready.known && !isDone(s) ? ready.step(s).short.length : 0;
    if (!short) return true;
    return askConfirm({ title: "Mark it done anyway?", body: short === 1 ? "1 part isn't here yet." : `${short} parts aren't here yet.`, confirm: "Mark done" });
  };
  // `next`: Done at the end of the open step closes it and opens the one to go on with.
  const tick = async (s: AssemblyStep, done: boolean, next = false) => {
    if (!(await sure(s, done))) return;
    if (done) tickedAt.current.set(s.id, clock());
    else tickedAt.current.delete(s.id);
    if (next) {
      const to = nextUp(list.filter((x) => x.id !== s.id && !x.draft && !finished.has(x.id) && !isDone(x)), ready, others);
      setOpen((o) => new Set([...o].filter((id) => id !== s.id)));
      if (to) show(to.id);
      else setTimeout(() => cardOf(s.id)?.scrollIntoView({ block: "start", behavior: "smooth" }), 50);
    }
    setTicks((t) => ({ ...t, [s.id]: { done, until: null } }));
    const r = await safeAction(() => tickAssemblyStep(robotId, s.id, done));
    if (r.error) {
      // Put back as it was. An answer that never came may have been saved: the server says.
      setTicks((t) => ({ ...t, [s.id]: undefined }));
      toast(r.error, true);
      if (r.dropped) recheck();
      return;
    }
    // The page's data takes the step's tick and its parts' counts in the same render as this one goes.
    if (r.live) onLive(r.live);
    else recheck();
    setTicks((t) => ({ ...t, [s.id]: undefined }));
    // Its parts went into the robot with it, or came out (lib/assembly/stepRobot.ts).
    const n = r.parts ?? 0;
    const said = n ? (done ? `${n} part${n === 1 ? "" : "s"} now in the robot` : `${n} part${n === 1 ? "" : "s"} taken out of the robot`) : "";
    const left = r.left ? `${r.left} part${r.left === 1 ? "" : "s"} not in stock yet, not counted` : "";
    if (said || left) toast([said, left].filter(Boolean).join(" · "));
  };

  // Done when the page opened: kept for the visit (the parent remounts this per place).
  const [finished] = useState(() => new Set(list.filter((s) => !s.draft && book.done(s)).map((s) => s.id)));
  const [showFinished, setShowFinished] = useState(false);
  const [active, setActive] = useState<string | null>(null); // the step whose picture is live
  // Every step is closed at first (Harel, 2026-12-26); in the reader those still to do are open, as the 3D isn't in them.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(reads ? list.filter((s) => !finished.has(s.id)).map((s) => s.id) : []));
  const cards = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null); // the reader's 3D
  const reader = useReader(cards, stage, reads);
  // A system with jobs is read a job at a time: its own page is the overview, and a step there opens its job.
  const overview = !reads && !!place.systemId && hasJobs(book, place.systemId);
  const { go: goReading, top: readingTop } = reader;
  useWakeLock(open.size > 0);
  // To a step's card. The address keeps it (#step-<id>), so a reload or a sent link opens it.
  const show = useCallback(
    (id: string) => {
      const inJobs = overview && column.find((s) => s.id === id);
      if (inJobs) {
        // Back comes to the overview, not to the link that led on from it.
        const { pathname, search } = window.location;
        window.history.replaceState(null, "", `${pathname}${search}`);
        return onOpen(place, id, inJobs.job?.en ?? "");
      }
      if (finished.has(id)) setShowFinished(true);
      setOpen((o) => new Set(o).add(id));
      const { pathname, search } = window.location;
      window.history.replaceState(null, "", `${pathname}${search}#step-${id}`);
      setTimeout(() => (reads ? goReading(id) : cardOf(id)?.scrollIntoView({ block: "start", behavior: "smooth" })), 50);
    },
    [finished, overview, column, onOpen, place, reads, goReading],
  );
  // The picture nearest the middle goes live once the scrolling rests: starting a 3D view for each one
  // that passes would make a phone stutter.
  useEffect(() => {
    if (reads) return;
    let rest: ReturnType<typeof setTimeout> | undefined;
    const pick = () => {
      const h = window.innerHeight;
      let best: { id: string; d: number } | null = null;
      for (const el of cards.current?.querySelectorAll<HTMLElement>("[data-shot]") ?? []) {
        const r = el.getBoundingClientRect();
        if (r.bottom < h * 0.3 || r.top > h * 0.7) continue;
        const d = Math.abs((r.top + r.bottom) / 2 - h / 2);
        if (!best || d < best.d) best = { id: el.dataset.shot!, d };
      }
      setActive(best?.id ?? null);
    };
    const later = () => {
      clearTimeout(rest);
      rest = setTimeout(pick, 160);
    };
    later();
    window.addEventListener("scroll", later, { passive: true });
    window.addEventListener("resize", later);
    const grown = new ResizeObserver(later); // a step opened or closed
    if (cards.current) grown.observe(cards.current);
    return () => {
      clearTimeout(rest);
      window.removeEventListener("scroll", later);
      window.removeEventListener("resize", later);
      grown.disconnect();
    };
  }, [list.length, showFinished, reads]);
  // The step to go on with, and whether it's off screen.
  const todo = list.filter((s) => !s.draft && !finished.has(s.id) && !isDone(s));
  const mineOn = (s: AssemblyStep) => !!me && working.on(s)?.id === me.id;
  const next = (todo.find(mineOn) ?? nextUp(todo, ready, others))?.id ?? null;
  const [away, setAway] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!next) return;
    const check = () => {
      const r = cardOf(next)?.getBoundingClientRect();
      // Down only once the reader has scrolled away (not for the next step just under the 3D).
      setAway(!r ? null : r.bottom < (reads ? readingTop() : 80) ? "up" : r.top > window.innerHeight - 80 && window.scrollY > 200 ? "down" : null);
    };
    const first = requestAnimationFrame(check);
    window.addEventListener("scroll", check, { passive: true });
    return () => {
      cancelAnimationFrame(first);
      window.removeEventListener("scroll", check);
    };
  }, [next, reads, readingTop]);
  // A column's drafts with those of the sub-assemblies it opens.
  const draftIds = list.flatMap((s) => [...(s.draft ? [s.id] : []), ...(s.kind === "sub" && s.systemId && s.subRef ? book.steps({ systemId: s.systemId, sub: s.subRef }).flatMap((x) => (x.draft ? [x.id] : [])) : [])]);
  const asks = useAsks(robotId, onLooked);
  const [approving, setApproving] = useState(false);
  const approve = async (ids: string[], next?: string) => {
    setApproving(true);
    const r = await safeAction(() => approveAssemblySteps(robotId, ids));
    setApproving(false);
    if (r.error) toast(r.error, true);
    else if (next) show(next);
  };
  const approveAll = async () => {
    const n = draftIds.length;
    if (await askConfirm({ title: n === 1 ? "Approve the draft?" : `Approve all ${n} drafts?`, body: "Everyone sees them after this. Look at each one first.", confirm: "Approve" })) await approve(draftIds);
  };

  // A link to one step, once the page is there.
  useEffect(() => {
    const id = location.hash.match(/^#step-([0-9a-f-]{36})$/)?.[1];
    if (!id) return;
    const t = setTimeout(() => show(id), 0);
    return () => clearTimeout(t);
  }, [show]);

  // The part's next step here: the first not done that has it, else the first that has it. A part
  // of a system or sub-assembly no step here uses opens that system or sub-assembly.
  const jumped = useRef(jump?.n ?? 0);
  useEffect(() => {
    if (!jump || jump.n === jumped.current) return;
    jumped.current = jump.n;
    const at = jump.step;
    if (at) {
      const t = setTimeout(() => show(at), 0);
      return () => clearTimeout(t);
    }
    const has = list.filter((s) => wholeKeys(book, s).some((i) => holds(i, jump.key)));
    const target = has.find((s) => !isDone(s)) ?? has[0];
    // In another job of the system.
    const other = target ? undefined : column.find((s) => wholeKeys(book, s).some((i) => holds(i, jump.key)));
    if (other) return onOpen(place, other.id, other.job?.en ?? "");
    if (!target) {
      const child = childOf(book, place, jump.key);
      if (child) return onOpen(child);
      const name = data.parts.find((p) => p.key === itemKey(jump.key))?.name ?? "That part";
      return toast(`${name} isn't in a step here yet.`);
    }
    const t = setTimeout(() => show(target.id), 0);
    return () => clearTimeout(t);
  });
  // A step named in the summary: here, or in a place under this one.
  const goTo = (p: Place, id: string) => (placeKey(p) === placeKey(place) && list.some((s) => s.id === id) ? show(id) : onOpen(p, id, jobOf(book, p, book.stepById.get(id)!)));

  const [editing, setEditing] = useState(false);
  const [editor, setEditor] = useState<EditorTarget | null>(null);
  const unsent = useRef<{ ids: string[]; timer: ReturnType<typeof setTimeout> } | null>(null);
  const sendOrder = useCallback(async () => {
    const wait = unsent.current;
    if (!wait) return;
    clearTimeout(wait.timer);
    unsent.current = null;
    const r = await safeAction(() => reorderAssemblySteps(robotId, place.systemId, place.sub, wait.ids));
    // The action's reply already carries the page drawn again (it revalidates).
    if (!r.error) return;
    toast(r.error, true);
    if (!unsent.current) setOrder(null);
  }, [robotId, place]);
  // Leaving this place right after a press still saves it.
  useEffect(() => () => void sendOrder(), [sendOrder]);
  const move = (i: number, by: number) => {
    const past = list[i + by]; // over the next one shown, whatever lies between them in the column
    if (!past) return;
    const id = list[i].id;
    const top = () => cardOf(id)?.getBoundingClientRect().top ?? 0;
    const ids = column.flatMap((s) => (s.id === id ? [] : [s.id]));
    ids.splice(ids.indexOf(past.id) + (by > 0 ? 1 : 0), 0, id);
    const was = top();
    flushSync(() => setOrder(ids));
    // The card stays under the mouse, so the next press moves the same step.
    window.scrollBy({ top: top() - was, behavior: "instant" });
    clearTimeout(unsent.current?.timer);
    unsent.current = { ids, timer: setTimeout(() => void sendOrder(), 500) };
  };
  const remove = async (s: AssemblyStep) => {
    // A sub-assembly step is the sub-assembly: it goes with its steps (Harel, 2026-12-20).
    const n = s.kind === "sub" ? innerSteps(book, s) : 0;
    // Kept in Settings → Recently deleted for 30 days, stills and all (2026-12-21).
    const body =
      s.kind === "sub"
        ? `This deletes the sub-assembly${n ? (n === 1 ? " and its step" : ` and its ${n} steps`) : ""}; its parts go back to the system. It stays in Settings → Recently deleted for 30 days.`
        : "It stays in Settings → Recently deleted for 30 days.";
    if (!(await askConfirm({ title: `Delete ${s.kind === "sub" ? "sub-assembly" : "step"} "${stepTitle(book, s) || "Step"}"?`, body, confirm: "Delete", danger: true }))) return;
    const r = await safeAction(() => deleteAssemblyStep(robotId, s.id));
    if (r.error) toast(r.error, true);
  };
  // The sub-assembly's name, asked in an Orbit window (not the browser's prompt(): Q7, 2026-12-21).
  const [naming, setNaming] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const rename = async () => {
    const { sub, systemId } = place;
    const name = naming?.trim();
    if (!sub || !systemId || !name) return;
    setSavingName(true);
    const r = await safeAction(() => renameAssemblySub(robotId, systemId, sub, name));
    setSavingName(false);
    if (r.error) toast(r.error, true);
    else setNaming(null);
  };

  const [apart, setApart] = useState(false);
  const goesOn = useKeptWork(robotId, place);
  // The finished system taken apart in 3D, for a computer or a tablet (Harel, 2026-12-29).
  const apartButton = canEdit && sys && (
    <button className="btn h-9 px-3 text-sm max-sm:hidden" disabled={!model && !onReload} onClick={() => setApart(true)}>
      <Icon name="cube" className="h-4 w-4" /> {goesOn ? "Go on taking it apart" : "Take it apart"}
    </button>
  );
  const [listOf, setListOf] = useState<ListTarget | null>(null);
  const short = ready.known ? ready.place(sys ? { systemId: sys.id, sub: null } : place).short.length : 0;
  const live = list.length - drafts.length;
  const done = list.filter((s) => !s.draft && isDone(s)).length;
  const [pictures, playIn3D] = usePictures();

  const mapped = !!sys && hasJobs(book, sys.id);
  const inView = (x: { step: AssemblyStep }) => job === null || list.some((s) => s.id === x.step.id);
  const now = ready.known ? ready.place(place).now.filter(inView) : [];
  const soon = ready.known ? ready.place(place).soon.filter(inView) : [];
  const rows = nextRows(now, working.who, me?.id ?? null, soon);
  // One job to take, for whoever has nothing to do (not on a job's or a sub-assembly's own page).
  const free = canTick && me && job === null && !place.sub && !rows.some((r) => r.worker?.id === me.id) && (
    <FreeButton
      book={book}
      place={place}
      jobs={freeJobs(book, rows, working.who)}
      onTake={(p, s) => {
        void working.press(s);
        goTo(p, s.id);
      }}
    />
  );
  const fetch = canTick && <FetchButton book={book} data={data} ready={ready} first={rows.filter((r) => !r.worker || r.worker.id === me?.id)} all={[...now, ...soon].filter((x) => !others(x.step))} />;
  // A job that's built leads on to one that waited for it.
  const here = jobs.find((j) => j.key === jobKey(place, job));
  const goOn = mapped && here && live > 0 && done === live ? nextJob(book, ready, jobs, here.key) : null;

  const early = list.filter((s) => finished.has(s.id));
  const after = place.sub ? book.steps({ systemId: place.systemId, sub: null }).find((s) => s.kind === "sub" && s.subRef === place.sub) : undefined;
  const card = (s: AssemblyStep) => {
    const i = list.indexOf(s); // among the ones shown; its number is its place in the column
    const worker = working.who(s);
    return (
      <StepCard
        key={s.id}
        book={book}
        data={data}
        ready={ready}
        place={place}
        list={column}
        step={s}
        index={column.indexOf(s)}
        model={model}
        copies={copies}
        onReload={onReload}
        open={!overview && open.has(s.id)}
        reading={reads ? { at: reader.spot?.id === s.id ? reader.spot.at : -1, onPick: (at) => goReading(s.id, at) } : undefined}
        ask={{
          asks: data.asks?.[s.id] ?? NO_ASKS,
          me: me?.id,
          ...(canTick && me && !s.draft && !s.redrawn && { onAsk: (shot, kind) => asks.ask(s.id, shot, kind) }),
          ...(canEdit && !s.redrawn && { onFixed: (shot) => asks.fixed(s.id, shot) }),
        }}
        news={canEdit && !s.draft && <StepNews step={s} asks={data.asks?.[s.id] ?? NO_ASKS} changes={changes[s.id]} busy={asks.busy} onPictures={(what) => asks.pictures(s.id, what)} onRight={() => void asks.stillRight(s.id)} />}
        onFold={() => (open.has(s.id) ? setOpen((o) => new Set([...o].filter((id) => id !== s.id))) : show(s.id))}
        live={!editor && !apart && !pictures && active === s.id}
        onLive={() => {
          playIn3D();
          setActive(s.id);
        }}
        done={isDone(s)}
        canWork={canTick}
        canTick={canTick && !s.draft && !innerSteps(book, s)}
        robotId={canEdit ? robotId : null}
        approve={
          s.draft && canEdit ? (
            <button className="btn-primary h-10 shrink-0 px-4 active:scale-[0.98]" disabled={approving} onClick={() => approve([s.id], (drafts.find((x) => list.indexOf(x) > i) ?? drafts.find((x) => x !== s))?.id)}>
              Approve
            </button>
          ) : null
        }
        worker={worker && !(open.has(s.id) && mineOn(s)) && <OnItName worker={worker} mine={worker.id === me?.id} />}
        onIt={me && canTick && !s.draft && <OnItButton mine={mineOn(s)} onPress={() => working.press(s)} />}
        onTick={(d) => tick(s, d)}
        onFinish={() => tick(s, true, true)}
        onMissing={() => setListOf({ filter: "missing", step: s })}
        onStep={show}
        onOpen={onOpen}
        tools={
          editing && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-raised/60 px-3 py-2">
              <button className="btn-primary h-9 px-3 text-sm" onClick={() => setEditor({ kind: s.kind, step: s })}>
                <Icon name="pencil" className="h-4 w-4" /> Edit
              </button>
              <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: "step", before: s.id })}>
                + Step here
              </button>
              {branchKind && (
                <button className="btn h-9 px-3 text-sm" onClick={() => setEditor({ kind: branchKind, before: s.id })}>
                  {`+ ${branchLabel} here`}
                </button>
              )}
              <span className="flex-1" />
              <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">
                ↑
              </button>
              <button className="btn h-9 w-9 justify-center px-0" onClick={() => move(i, 1)} disabled={i === list.length - 1} aria-label="Move down">
                ↓
              </button>
              <button className="btn h-9 px-3 text-sm text-bad" onClick={() => remove(s)}>
                Delete
              </button>
            </div>
          )
        }
      />
    );
  };

  return (
    <main className="min-w-0 space-y-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {place.sub && <span className="h-4 w-4 rounded" style={{ background: subColor(place.sub) }} />}
        <h1 translate="no" dir="auto" className="display min-w-0 truncate text-2xl text-accent">{job !== null && here ? <JobName job={here} book={book} /> : title}</h1>
        {(place.sub || job !== null) && sys && <span className="text-sm text-muted">in {sys.name}</span>}
        {!sys && <span className="text-sm text-muted">whole robot</span>}
        <Progress done={done} total={live} />
        <span className="flex-1" />
        {ready.known && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setListOf({ filter: "all" })}>
            <Icon name="list" className="h-4 w-4" /> <span>Parts list</span>
            {short > 0 && <span className="rounded-full bg-amber-500/15 px-1.5 text-[0.6875rem] text-warn tabular-nums">{`${short} missing`}</span>}
          </button>
        )}
        {canEdit && editing && place.sub && (
          <button className="btn h-9 px-3 text-sm" onClick={() => setNaming(title)}>
            Rename
          </button>
        )}
        {job === null && apartButton}
        {canEdit && (
          <button className={`h-9 px-3 text-sm ${editing ? "btn-primary" : "btn"}`} onClick={() => setEditing((e) => !e)}>
            <Icon name="pencil" className="h-4 w-4" /> {editing ? "Done editing" : "Edit steps"}
          </button>
        )}
      </header>

      {canEdit && draftIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm">
          <span className="font-semibold text-warn">{draftIds.length === 1 ? "1 draft to check" : `${draftIds.length} drafts to check`}</span>
          <span className="hidden sm:inline min-w-0 flex-1 text-fg-2">Only the CAD Team sees them until they are approved.</span>
          <button className="btn h-9 px-3" disabled={approving} onClick={approveAll}>
            Approve all
          </button>
          <CopiedToLook book={book} steps={[...list, ...(place.sub ? [] : list.flatMap((s) => (s.kind === "sub" && s.systemId && s.subRef ? book.steps({ systemId: s.systemId, sub: s.subRef }) : [])))]} onGo={goTo} />
        </div>
      )}

      {canEdit && <ToLook book={book} data={data} place={place} changes={changes} onGo={goTo} onOpen={onOpen} />}

      <StepDots dots={list.map((s) => ({ id: s.id, n: column.indexOf(s) + 1, name: stepTitle(book, s, lang), done: isDone(s), draft: !!s.draft }))} onGo={show} reading={reads ? (reader.spot?.id ?? null) : undefined} />
      <div className={reads ? "@container" : ""}>
      <div className={reads ? "gap-4 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_23rem] @5xl:grid-cols-[minmax(0,1fr)_27rem] @7xl:grid-cols-[minmax(0,1fr)_31rem]" : ""}>
      {reads && (
        <ReaderStage
          book={book}
          data={data}
          ready={ready}
          place={place}
          list={column}
          steps={list}
          model={model}
          reader={reader}
          stage={stage}
          robotId={canEdit ? robotId : null}
          canWork={canTick}
          isDone={isDone}
          pictures={pictures}
          asleep={!!editor || apart}
          onLive={playIn3D}
          onReload={onReload}
        />
      )}
      <div ref={cards} className="min-w-0 space-y-4 pb-[25vh]">
        {/* With a build map at the side, that says it. */}
        {!mapped && <ReadySummary book={book} place={place} ready={ready} onStep={show} onMissing={() => setListOf({ filter: "missing" })} />}
        {!list.length && canEdit && offer && !place.sub && <CopyGuideOffer robotId={robotId} systemId={place.systemId} offer={offer} />}
        {!list.length && !(canEdit && offer && !place.sub) && <p className="rounded-lg border border-dashed border-line p-6 text-center text-sm text-muted">{canEdit ? sys ? "No steps yet. Take it apart in 3D, or edit steps to write the first one." : "No steps yet. Edit steps to write the first one." : "No steps written here yet."}</p>}
        {job === null ? (
          <NextSteps book={book} place={place} rows={rows} me={me?.id} onGo={goTo} free={free}>
            {fetch}
          </NextSteps>
        ) : (
          rows.length > 0 && fetch
        )}
        <OpensList opens={opens} />
        <div className="flex flex-col gap-3">
          {early.length > 0 && (
            <section className="rounded-lg border border-line bg-surface">
              <button className="press flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm font-semibold pointer-coarse:min-h-11" onClick={() => setShowFinished((v) => !v)} aria-expanded={showFinished}>
                <span className="text-fg-2">{showFinished ? "▾" : "▸"}</span>
                <span>Finished</span>
                <span className="rounded-full bg-emerald-500/15 px-1.5 text-[0.6875rem] text-ok tabular-nums">{early.length}</span>
              </button>
              {showFinished && <div className="flex flex-col gap-3 border-t border-line p-3">{early.map(card)}</div>}
            </section>
          )}
          {list.filter((s) => !finished.has(s.id)).map(card)}
        </div>
        {/* A sub-assembly's last card leads on to where it goes in its system. */}
        {goOn && (
          <button className="btn h-11 w-full justify-center" onClick={() => onOpen(goOn.place, undefined, goOn.job)}>
            <span>Continue in</span> <JobName job={goOn} book={book} className="truncate" /> →
          </button>
        )}
        {!goOn && after && sys && list.length > 0 && (
          <button className="btn h-11 w-full justify-center" onClick={() => onOpen({ systemId: sys.id, sub: null }, after.id, mapped ? (after.job?.en ?? "") : null)}>
            {`Continue in ${sys.name} →`}
          </button>
        )}
        {editing && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary h-10 px-4" onClick={() => setEditor({ kind: "step" })}>
              + Step
            </button>
            {branchKind && (
              <button className="btn h-10 px-4" onClick={() => setEditor({ kind: branchKind })}>
                {`+ ${branchLabel}`}
              </button>
            )}
          </div>
        )}
        {editing && sys && <p className="text-xs text-subtle sm:hidden">To write the steps by taking the 3D apart, open this page on a computer or a tablet.</p>}
        {editing && (
          <p className="text-xs text-subtle">
            {!sys ? "A system step stands for a whole system; its own steps are written on its page. " : !place.sub ? "A sub-assembly is a step holding some of the system's parts; its own steps are written on its page. " : ""}
            {countUnused(book, place, new Set(column.flatMap((s) => stepKeys(book, s))))}
          </p>
        )}
      </div>
      </div>
      </div>

      {away && next && !editor && !reader.run && (
        <button onClick={() => show(next)} className="btn-primary fixed inset-x-0 bottom-4 z-30 mx-auto h-11 w-fit animate-pop px-4 shadow-lg active:scale-[0.98]">
          {away === "up" ? "↑" : "↓"} <span>{`Back to step ${column.findIndex((s) => s.id === next) + 1}`}</span>
        </button>
      )}

      <Dialog open={naming !== null} onClose={() => setNaming(null)} title="Sub-assembly name">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <input translate="no" className="input w-full" value={naming ?? ""} onChange={(e) => setNaming(e.target.value)} maxLength={80} placeholder="Gearbox" aria-label="Sub-assembly name" autoFocus />
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn min-h-10" onClick={() => setNaming(null)}>
              Cancel
            </button>
            <button type="submit" className="btn-primary min-h-10" disabled={savingName || !naming?.trim()}>
              {savingName ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </Dialog>

      <Suspense>
        {editor && (
          <StepEditor
            robotId={robotId}
            book={book}
            data={data}
            place={place}
            list={column}
            job={job === null ? null : (here?.name ?? null)}
            model={model}
            onReload={onReload}
            target={editor}
            onClose={(id) => {
              setEditor(null);
              if (id) show(id);
            }}
          />
        )}
        {apart && place.systemId && (
          <TakeApart
            robotId={robotId}
            title={title}
            book={book}
            data={data}
            place={place as Place & { systemId: string }}
            list={list}
            model={model}
            onReload={onReload}
            onClose={(id) => {
              setApart(false);
              if (id) show(id);
            }}
          />
        )}
        {listOf && <PartsList book={book} ready={ready} place={place} title={sys?.name ?? robotName} target={listOf} canWork={canTick} onGo={goTo} onClose={() => setListOf(null)} />}
      </Suspense>
    </main>
  );
}

// The steps in the order being made by hand; as they were when one was added or deleted since.
function inOrder(steps: AssemblyStep[], order: string[] | null): AssemblyStep[] {
  if (!order || order.length !== steps.length) return steps;
  const at = new Map(steps.map((s) => [s.id, s]));
  const list = order.flatMap((id) => at.get(id) ?? []);
  return list.length === steps.length ? list : steps;
}

// How many steps the sub-assembly or system a step stands for has (0 for a plain step).
function innerSteps(book: Book, s: AssemblyStep) {
  const inner = standsFor(s);
  return inner ? book.steps(inner).length : 0;
}

function countUnused(book: Book, place: Place, used: Set<string>) {
  if (!place.systemId) return "";
  // By part: one with some copies in a step counts as in one.
  const usedKeys = new Set([...used].map(itemKey));
  const all = book.keys(place).filter((k) => place.sub || !book.subOfKey.has(k));
  const left = all.filter((k) => !usedKeys.has(k)).length;
  return left ? `${left} part${left === 1 ? "" : "s"} here aren't in a step yet (not every part needs one).` : "";
}
