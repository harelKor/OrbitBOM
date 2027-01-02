"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { SHOT_BACK } from "@/components/viewer/shots";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { covers, itemKey } from "@/lib/assembly/copies";
import { partFinder, rowsOf } from "@/lib/assembly/copySizes";
import { isFastener } from "@/lib/assembly/fastenerSize";
import type { Place } from "@/lib/assembly/groups";
import { say, shotsOf, type Scene, type StepShot } from "@/lib/assembly/guide";
import type { Readiness } from "@/lib/assembly/ready";
import { earlierKeys, standsFor, stepKeys, stepRefsOf, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { AskButton, Asked, type AskFor } from "./Asks";
import { CopiedNote } from "./CopyGuide";
import { Progress } from "./Progress";
import { ReadyLine } from "./ReadyLine";
import { StillShot } from "./ShotStage";
import { hasFilm, StepFilm, type Chapter } from "./StepFilm";
import { lostParts, StepSide, useStepParts, WhyNow } from "./StepSide";
import { Flyers, makeFeed, Tray, TurnSign, type FilmFeed } from "./Tray";
import { NEW_PART } from "./colors";
import { oldFlip, oldStill, useFillStills, useStills } from "./stills";
import { partOf, useStepView } from "./stepView";

// In the reader: which of its sentences the 3D shows (-1: none).
type Reading = { at: number; onPick: (i: number) => void };
type FilmAt = { chapter: Chapter; setChapter: (c: Chapter) => void };
const NONE: ReadonlySet<string> = new Set();
type Props = {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  step: AssemblyStep;
  index: number;
  model: ViewerModel | null | undefined;
  copies: ReadonlyMap<string, readonly string[]> | undefined; // every part's copies in the 3D, for the parts that left CAD
  onReload?: () => void;
  open: boolean;
  onFold: () => void; // open it (it scrolls to its title), or close it
  live: boolean; // its picture is the live 3D
  onLive: () => void;
  done: boolean;
  canTick: boolean;
  canWork: boolean;
  robotId: string | null; // set for who writes steps: their browser keeps the stills a step has none of yet
  approve: React.ReactNode; // on a draft
  worker: React.ReactNode; // who is building it now
  onIt: React.ReactNode; // "I'm on it", on the open step
  onTick: (done: boolean) => void;
  onFinish: () => void; // Done at the end of the open step: ticks it, closes it and opens the next one
  onMissing: () => void;
  onStep: (id: string) => void;
  onOpen: (p: Place) => void;
  tools: React.ReactNode;
  reading?: Reading;
  ask?: AskFor; // "?" on its sentences
  news?: React.ReactNode; // what CAD has to look at in it (Asks.tsx StepNews)
};

// One step: one film on top that plays through its pictures, a line for each under it (tap one to see it
// again), and what goes with them beside (Harel, 2026-12-26). Closed at first, only its title; a press on
// the header opens or closes it, and nothing else on the card does.
export function StepCard(p: Props) {
  const { book, data, ready, list, step, index, done, canTick, open } = p;
  const lang = useLang();
  const inner = standsFor(step);
  const canBuild = !ready.known || ready.step(step).state === "now";
  const box = useRef<HTMLElement>(null);
  const near = useNear(box);
  // Kept here, not in the pictures: those are drawn anew as the card comes near.
  const [chapter, setChapter] = useState<Chapter>({ at: 0, n: 0 });
  const film: FilmAt = { chapter, setChapter };
  const fold = () => {
    // Closed from far down: its title comes back into view, not whatever came up from under it.
    const back = open && box.current!.getBoundingClientRect().top < 0;
    flushSync(p.onFold);
    if (back) box.current?.scrollIntoView({ block: "start" });
  };
  const press = (e: React.MouseEvent) => {
    const at = e.target as Element;
    if (!e.currentTarget.contains(at) || at.closest("button, a, dialog") || !window.getSelection()?.isCollapsed) return;
    fold();
  };
  return (
    <article ref={box} id={`step-${step.id}`} className={`scroll-mt-[var(--read-top,calc(var(--topbar-h)+4rem))] overflow-hidden rounded-xl border-2 bg-surface shadow-md lg:scroll-mt-[var(--read-top,5rem)] ${open ? "my-4" : "hover:border-accent/60"} ${done ? "border-emerald-500/50 border-l-[6px] border-l-emerald-500" : "border-line-strong"}`}>
      {p.tools}
      <header onClick={press} className="flex cursor-pointer items-center gap-3 bg-raised/60 px-3 py-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : "bg-accent text-white"}`}>{index + 1}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-semibold">
            {inner && <Icon name={inner.sub ? "layers" : "cube"} className="mr-1.5 inline h-4 w-4 align-[-2px] text-fg-2" />}
            <span translate="no" dir="auto">{stepTitle(book, step, lang)}</span>
          </h2>
          {!inner && <Takes book={book} data={data} step={step} />}
          {step.draft && <p className="text-xs font-bold text-warn">Draft · only the CAD Team sees it</p>}
          {!step.draft && <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={p.onMissing} onMore={canTick ? () => p.onTick(true) : undefined} />}
          {!done && p.worker}
          {p.tools && lostParts(data, step, p.copies) && <p className="text-xs font-semibold text-warn">Some of its parts aren&apos;t in CAD any more. Edit it to take them out.</p>}
        </div>
        {open && !done && p.onIt}
        {step.draft ? p.approve : inner && !canTick ? <Progress {...book.progress(inner)} /> : <DoneButton step={step} done={done} canTick={canTick} offer={!open && canBuild} onTick={p.onTick} />}
        <button type="button" onClick={fold} aria-expanded={open} aria-label={open ? "Fold this step" : "Open this step"} className="press -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-fg-2 hover:bg-raised">
          <Icon name="chevron" className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
      </header>
      {open && <CopiedNote step={step} />}
      {open && p.news}
      {open && (p.reading ? <Words {...p} reading={p.reading} /> : near ? <Near {...p} {...film} /> : <Far {...p} {...film} />)}
      {/* Where the work on it ends (Harel, 2026-12-29): the last thing read is what to check. */}
      {open && canTick && !done && (
        <div className="border-t border-line p-3">
          <button type="button" onClick={p.onFinish} className="press flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-lg font-semibold text-white hover:bg-emerald-700 active:scale-[0.98]">
            ✓ <span>Done</span>
          </button>
        </div>
      )}
    </article>
  );
}

// Within about a screen of what's seen. Working out what a step's 3D shows takes a while on a big
// system, so the cards further away hold only their kept stills, at the same size.
function useNear(ref: React.RefObject<HTMLElement | null>) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const o = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "1000px 0px" });
    o.observe(ref.current!);
    return () => o.disconnect();
  }, [ref]);
  return near;
}

function Near(p: Props & FilmAt) {
  const { book, data, place, list, step, model, robotId, live, chapter, setChapter } = p;
  const lang = useLang();
  const view = useStepView(book, data, place, list, step, model);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const [feed] = useState(makeFeed);
  const flip = step.guide?.flip;
  // A still in the look before this one is drawn again; until then it's better than nothing.
  const old = !!flip && oldFlip(flip, view.sigs[view.scenes.length], !!robotId);
  const drawn = useStills(tools, [
    ...view.scenes.map((scene, i) => ({ scene, url: oldStill(view.shots[i], view.sigs[i], !!robotId) ? null : view.shots[i].imageUrl })),
    ...(view.flip ? [{ scene: view.flip.ok, url: old ? null : flip?.okUrl }, { scene: view.flip.bad, url: old ? null : flip?.badUrl }] : []),
  ]);
  useFillStills(robotId, step, drawn, view.sigs);
  const n = view.shots.length;
  const at = Math.min(chapter.at, n - 1);
  const sentences = useMemo(() => view.shots.map((x) => say(x.text, lang)), [view.shots, lang]);
  const own = useMemo(() => new Set(stepKeys(book, step)), [book, step]);
  // The copies this step takes of a part, for a row of the checklist.
  // The parts that have a copy in this step's 3D: only those fly out of the tray.
  const drawnParts = useMemo(() => {
    const find = partFinder(data);
    const mine = [...own];
    return new Set([...view.names.keys()].flatMap((k) => (mine.some((i) => covers(i, k)) ? [find(k)?.id ?? ""] : [])));
  }, [view.names, own, data]);
  const light = (partId: string | null) =>
    setPicked(partId === null || !live ? null : [...view.names.keys()].filter((k) => partOf(data, k)?.id === partId && [...own].some((i) => covers(i, k))));
  const url = drawn[at] || view.shots[at]?.imageUrl || null;
  return (
    <Body
      {...p}
      refs={view.refs}
      flipUrls={[drawn[n] || flip?.okUrl || null, drawn[n + 1] || flip?.badUrl || null]}
      onLight={light}
      feed={view.shown && live && view.scenes[at] ? feed : null}
      inModel={drawnParts}
      picture={
        view.shown && live && view.scenes[at] ? (
          <StepFilm data={data} view={view} sentences={sentences} chapter={chapter} onChapter={setChapter} picked={picked} stills={drawn} feed={feed} onTools={setTools} />
        ) : (
          <Asleep url={url} scene={view.scenes[at]} model={model} film={hasFilm(view.scenes)} shown={!!view.shown} onLive={p.onLive} onReload={p.onReload} />
        )
      }
    />
  );
}

// The step's sentences, one a picture; a press plays that picture. `step`: in the reader, where the one on
// the reading line is what the 3D shows (Reader.tsx); `at` -1: another step is being read.
function Sentences({ shots, at, onPick, step, ask }: { shots: readonly StepShot[]; at: number; onPick: (i: number) => void; step?: string; ask?: AskFor }) {
  const lang = useLang();
  return (
    <ol className="overflow-hidden rounded-xl border border-line">
      {shots.map((s, i) => {
        const on = i === at;
        return (
          <li key={s.id} data-say={step} data-at={i} className="border-line not-first:border-t">
            <div className={`flex transition-colors ${on ? "bg-orange-500/8" : ""}`}>
              <button
                type="button"
                onClick={() => onPick(i)}
                aria-current={on ? "step" : undefined}
                style={on ? { borderLeftColor: NEW_PART } : undefined}
                className={`press flex min-h-12 min-w-0 flex-1 items-start gap-3 border-l-4 py-2.5 pl-3 text-left transition-colors ${ask?.onAsk ? "pr-1" : "pr-3"} ${on ? "" : "border-transparent hover:bg-raised"}`}
              >
                {shots.length > 1 && <span style={on ? { background: NEW_PART } : undefined} className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${on ? "text-white" : "bg-raised text-fg-2"}`}>{i + 1}</span>}
                <span className="min-w-0 flex-1">
                  {s.turn && (
                    <span className="mr-1.5 inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-1.5 py-px align-[1px] text-xs font-bold text-orange-600">
                      <Icon name="turn" className="h-3 w-3" /> <span>Turn it over</span>
                    </span>
                  )}
                  {/* In the reader every line keeps its size, or the page would move under the one being read. */}
                  <span translate="no" dir="auto" className={`leading-snug ${step ? `text-lg ${on ? "font-semibold" : "text-fg-2"}` : on ? "text-lg font-semibold" : "text-base text-fg-2"}`}>{say(s.text, lang)}</span>
                </span>
              </button>
              {ask && <AskButton shot={s.id} ask={ask} />}
            </div>
            {ask && <Asked shot={s.id} ask={ask} />}
          </li>
        );
      })}
    </ol>
  );
}

// An open step in the reader: its words only, as the 3D stays beside them.
function Words(p: Props & { reading: Reading }) {
  const { book, list, step, reading } = p;
  const lang = useLang();
  const refs = useMemo(() => stepRefsOf(book, list, step), [book, list, step]);
  const inner = standsFor(step);
  const shots = shotsOf(step);
  const said = shots.some((s) => say(s.text, lang));
  const flip = step.guide?.flip;
  return (
    <div className="space-y-4 border-t border-line p-3" {...(!said && { "data-say": step.id, "data-at": 0 })}>
      <WhyNow step={step} />
      {said && <Sentences shots={shots} at={reading.at} onPick={reading.onPick} step={step.id} ask={p.ask} />}
      {inner?.systemId && <Inside book={book} inner={{ systemId: inner.systemId, sub: inner.sub }} onOpen={p.onOpen} />}
      <StepSide book={book} step={step} refs={refs} flipUrls={[flip?.okUrl ?? null, flip?.badUrl ?? null]} onStep={p.onStep} />
    </div>
  );
}

// Not the one being read: its still, and a tap makes it live.
function Asleep({ url, scene, model, film, shown, onLive, onReload }: { url: string | null; scene: Scene | undefined; model: ViewerModel | null | undefined; film: boolean; shown: boolean; onLive: () => void; onReload?: () => void }) {
  if (!scene) return null;
  return (
    <>
      {url && <StillShot url={url} scene={scene} />}
      {onReload && !url ? (
        <div className="absolute inset-0 flex items-center justify-center bg-surface p-6">
          <LoadFailed onRetry={onReload} />
        </div>
      ) : shown ? (
        <button type="button" className="group absolute inset-0 flex items-center justify-center" onClick={onLive} aria-label="Show this step in 3D">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors group-hover:bg-white/25">
            <Icon name={film ? "resume" : "cube"} className="h-7 w-7" />
          </span>
        </button>
      ) : (
        !url && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/60">{model === null ? "No 3D model yet" : "Loading the 3D view…"}</p>
      )}
    </>
  );
}

function Far(p: Props & FilmAt) {
  const { book, list, step } = p;
  const refs = useMemo(() => stepRefsOf(book, list, step), [book, list, step]);
  const flip = step.guide?.flip;
  const url = shotsOf(step)[p.chapter.at]?.imageUrl;
  return (
    <Body
      {...p}
      refs={refs}
      flipUrls={[flip?.okUrl ?? null, flip?.badUrl ?? null]}
      // eslint-disable-next-line @next/next/no-img-element
      picture={url && <img src={url} alt="" loading="lazy" className="h-full w-full object-contain" />}
    />
  );
}

function Body({
  book,
  data,
  ready,
  list,
  step,
  index,
  model,
  live,
  done,
  canWork,
  onStep,
  onOpen,
  onLive,
  refs,
  flipUrls,
  picture,
  chapter,
  setChapter,
  ask,
  onLight,
  feed = null,
  inModel = NONE,
}: Props & FilmAt & { refs: ReturnType<typeof stepRefsOf>; flipUrls: [string | null, string | null]; picture: React.ReactNode; onLight?: (partId: string | null) => void; feed?: FilmFeed | null; inModel?: ReadonlySet<string> }) {
  const lang = useLang();
  const inner = standsFor(step);
  // Nothing drawn yet at this point of the build: words only, no empty picture.
  const drawn = useMemo(() => new Set(model?.placements.map((x) => x.k)), [model]);
  const blank = useMemo(
    () => !!model && !step.guide?.shots.length && !step.imageUrl && ![...stepKeys(book, step), ...earlierKeys(book, list, index), ...refs.flatMap((x) => x.keys)].some((k) => drawn.has(itemKey(k))),
    [model, drawn, book, list, step, index, refs],
  );
  const shots = blank ? [] : shotsOf(step);
  const many = shots.length > 1;
  const only = shots.length === 1 ? say(shots[0].text, lang) : "";
  const rows = useStepParts(book, data, ready, step, done);
  const frame = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const tray = rows.parts.length + rows.screws.length > 0;
  // About how tall what goes beside the picture is, in px. Nothing: the picture takes the whole width. Little:
  // the sentences go beside it too, so no half of the card stands empty (Harel, 2026-12-26).
  const g = step.guide;
  // What goes in the column beside the picture: what to do, then tools, what to check, right and wrong, the
  // note. Only one sentence and nothing else: it goes under a picture the whole width (Harel, 2026-12-26).
  const side = (g?.tools.length ? 1 : 0) + (say(g?.check, lang) ? 1 : 0) + (say(g?.warn, lang) ? 1 : 0) + (g?.flip ? 1 : 0) + refs.length + (step.body ? 1 : 0);
  const why = !!say(g?.why, lang);
  const column = many || side > 0 || !!inner?.systemId || blank;
  const wide = !blank && !column && !why;
  const said = (
    <>
      {why && <WhyNow step={step} />}
      {only && (
        <div>
          <div className="flex">
            <p translate="no" dir="auto" className={`min-w-0 flex-1 text-lg leading-snug font-medium ${wide ? "p-4" : "px-1"}`}>{only}</p>
            {ask && <AskButton shot={shots[0].id} ask={ask} />}
          </div>
          {ask && <Asked shot={shots[0].id} ask={ask} />}
        </div>
      )}
      {many && (
        <section>
          <h3 className="label px-1">What to do</h3>
          <Sentences
            shots={shots}
            at={chapter.at}
            onPick={(i) => {
              setChapter({ at: i, n: chapter.n + 1 });
              if (!live) onLive();
            }}
            ask={ask}
          />
        </section>
      )}
    </>
  );
  return (
    <div className="@container border-t border-line">
      <div className={wide || (blank && !tray) ? "" : "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_20rem] @5xl:grid-cols-[minmax(0,1fr)_26rem] @6xl:grid-cols-[minmax(0,1fr)_30rem]"}>
        <div className={blank && !tray ? "hidden" : `min-w-0 ${wide ? "" : "@3xl:flex @3xl:flex-col @3xl:border-r @3xl:border-line"}`}>
          {/* Dark in the light look too, live or not, so a picture doesn't change as it wakes. The tray is part of it. */}
          <div ref={frame} className="relative @3xl:flex-1" style={{ background: SHOT_BACK }}>
            {!blank && (
              <div ref={stage} data-shot={step.id} className={`relative aspect-[4/3] w-full overflow-hidden sm:aspect-[16/10] [&_canvas]:bg-transparent! ${wide ? "sm:max-h-[60vh]" : ""}`}>
                {picture}
                {feed && <TurnSign feed={feed} />}
              </div>
            )}
            {tray && <Tray data={data} step={step} rows={rows} done={done} canWork={canWork} feed={feed} drawn={inModel} onLight={onLight} />}
            {feed && tray && <Flyers data={data} feed={feed} frameRef={frame} stageRef={stage} rows={rows} />}
          </div>
          {wide && said}
        </div>
        {!wide && (
          <div className={`space-y-4 p-3 ${blank && !tray ? "" : "max-@3xl:border-t max-@3xl:border-line"}`}>
            {said}
            {inner?.systemId && <Inside book={book} inner={{ systemId: inner.systemId, sub: inner.sub }} onOpen={onOpen} />}
            {side > 0 && <StepSide book={book} step={step} refs={refs} flipUrls={flipUrls} onStep={onStep} />}
          </div>
        )}
      </div>
    </div>
  );
}

// A step that stands for a sub-assembly or a system: its own steps, built before it goes in here, and the way in.
function Inside({ book, inner, onOpen }: { book: Book; inner: Place & { systemId: string }; onOpen: (p: Place) => void }) {
  const lang = useLang();
  const list = book.steps(inner).filter((s) => !s.draft);
  const { done, total } = book.progress(inner);
  const name = inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId);
  const MOST = 8;
  return (
    <section className="space-y-3">
      <div>
        <h3 className="label px-1">{inner.sub ? "Built on the bench first" : "Built first, in its own steps"}</h3>
        {total > 0 && (
          <div className="flex items-center gap-2 px-1">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
            </div>
            <span className="text-xs font-semibold text-fg-2 tabular-nums">{`${done}/${total}`}</span>
          </div>
        )}
      </div>
      {list.length > 0 ? (
        <ol className="space-y-0.5">
          {list.slice(0, MOST).map((s, i) => {
            const ok = book.done(s);
            return (
              <li key={s.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-[0.9375rem]">
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[0.6875rem] font-bold tabular-nums ${ok ? "bg-emerald-500 text-white" : "bg-raised text-fg-2"}`}>{ok ? <Icon name="check" className="h-3 w-3" /> : i + 1}</span>
                <span translate="no" dir="auto" className={`min-w-0 flex-1 truncate ${ok ? "text-muted line-through decoration-1" : ""}`}>{stepTitle(book, s, lang)}</span>
              </li>
            );
          })}
          {list.length > MOST && <li className="px-1 text-xs text-muted">{`and ${list.length - MOST} more`}</li>}
        </ol>
      ) : (
        <p className="px-1 text-sm text-muted">No steps written yet.</p>
      )}
      <button className="btn-primary h-12 w-full justify-center px-4 text-base" onClick={() => onOpen(inner)}>
        Open <span translate="no">{name}</span> →
      </button>
    </section>
  );
}

// What a step takes, on its title's card, so a closed one says what to bring: "2 parts · 16 screws · 4 mm hex key".
function Takes({ book, data, step }: { book: Book; data: AssemblyData; step: AssemblyStep }) {
  const { parts, screws } = useMemo(() => {
    const rows = rowsOf(data, stepKeys(book, step), step.systemId).map((r) => ({ screw: isFastener(r.part.name), n: r.copies ?? r.part.qty }));
    return { parts: rows.filter((r) => !r.screw).reduce((n, r) => n + r.n, 0), screws: rows.filter((r) => r.screw).reduce((n, r) => n + r.n, 0) };
  }, [book, data, step]);
  const tools = step.guide?.tools ?? [];
  if (!parts && !screws && !tools.length) return null;
  const bit = "inline-flex items-center gap-1 whitespace-nowrap";
  return (
    <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
      {parts > 0 && (
        <span className={bit}>
          <Icon name="box" className="h-3.5 w-3.5" /> <span>{parts === 1 ? "1 part" : `${parts} parts`}</span>
        </span>
      )}
      {screws > 0 && (
        <span className={bit}>
          <Icon name="screw" className="h-3.5 w-3.5" /> <span>{screws === 1 ? "1 screw" : `${screws} screws`}</span>
        </span>
      )}
      {tools.length > 0 && (
        <span className={`${bit} min-w-0 max-sm:hidden`}>
          <Icon name="wrench" className="h-3.5 w-3.5 shrink-0" />{" "}
          <span translate="no" dir="auto" className="truncate">{tools.join(", ")}</span>
        </span>
      )}
    </p>
  );
}

// On the title: done, with who and when; a tap takes it back. A closed step that can be built now offers it
// as an outline only, so a stray thumb doesn't build a step (Harel, 2026-12-29).
function DoneButton({ step, done, canTick, offer, onTick }: { step: AssemblyStep; done: boolean; canTick: boolean; offer: boolean; onTick: (done: boolean) => void }) {
  if (!done && !(canTick && offer)) return null;
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        disabled={!canTick}
        onClick={() => onTick(!done)}
        className={`press inline-flex h-10 items-center gap-1.5 rounded-md px-3 font-semibold active:scale-[0.98] sm:px-4 ${done ? "bg-emerald-500/15 text-ok" : "border border-emerald-600/60 text-ok hover:bg-emerald-500/10"}`}
      >
        ✓ <span>Done</span>
      </button>
      {done && step.tick && (
        // On a phone the name over the time: in one line they left the title a word wide.
        <span className="flex max-w-24 flex-col items-end text-[0.6875rem] text-subtle sm:max-w-none sm:flex-row sm:gap-1">
          <span translate="no" dir="auto" className="max-w-full truncate">{step.tick.by ?? "Someone"}</span>
          <span className="max-sm:hidden">·</span>
          <LocalTime at={step.tick.at} />
        </span>
      )}
    </span>
  );
}
