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
import type { Place } from "@/lib/assembly/groups";
import { say, shotsOf, type Scene } from "@/lib/assembly/guide";
import type { Readiness } from "@/lib/assembly/ready";
import { earlierKeys, standsFor, stepKeys, stepRefsOf, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { CopiedNote } from "./CopyGuide";
import { Progress } from "./Progress";
import { ReadyLine } from "./ReadyLine";
import { StillShot } from "./ShotStage";
import { hasFilm, StepFilm, type Chapter } from "./StepFilm";
import { lostParts, StepSide, useStepParts } from "./StepSide";
import { oldFlip, oldStill, useFillStills, useStills } from "./stills";
import { partOf, useStepView } from "./stepView";

type FilmAt = { chapter: Chapter; setChapter: (c: Chapter) => void };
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
    <article ref={box} id={`step-${step.id}`} className={`scroll-mt-[calc(var(--topbar-h)+4rem)] overflow-hidden rounded-xl border-2 bg-surface shadow-md lg:scroll-mt-20 ${open ? "my-4" : "hover:border-accent/60"} ${done ? "border-emerald-500/50" : "border-line-strong"}`}>
      {p.tools}
      <header onClick={press} className="flex cursor-pointer items-center gap-3 bg-raised/60 px-3 py-3">
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : "bg-accent text-white"}`}>{index + 1}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-semibold">
            {inner && <Icon name={inner.sub ? "layers" : "cube"} className="mr-1.5 inline h-4 w-4 align-[-2px] text-fg-2" />}
            <span translate="no" dir="auto">{stepTitle(book, step, lang)}</span>
          </h2>
          {step.draft && <p className="text-xs font-bold text-amber-600">Draft · only the CAD Team sees it</p>}
          {!step.draft && <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={p.onMissing} onMore={canTick ? () => p.onTick(true) : undefined} />}
          {step.draft && <CopiedNote step={step} />}
          {!done && p.worker}
          {p.tools && lostParts(data, step, p.copies) && <p className="text-xs font-semibold text-amber-600">Some of its parts aren&apos;t in CAD any more. Edit it to take them out.</p>}
        </div>
        {open && !done && p.onIt}
        {step.draft ? p.approve : inner && !canTick ? <Progress {...book.progress(inner)} /> : <DoneButton step={step} done={done} canTick={canTick} offer={!open && canBuild} onTick={p.onTick} />}
        <button type="button" onClick={fold} aria-expanded={open} aria-label={open ? "Fold this step" : "Open this step"} className="press -mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-fg-2 hover:bg-raised">
          <Icon name="chevron" className={`h-4 w-4 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
      </header>
      {open && (near ? <Near {...p} {...film} /> : <Far {...p} {...film} />)}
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
  const light = (partId: string | null) =>
    setPicked(partId === null || !live ? null : [...view.names.keys()].filter((k) => partOf(data, k)?.id === partId && [...own].some((i) => covers(i, k))));
  const url = drawn[at] || view.shots[at]?.imageUrl || null;
  return (
    <Body
      {...p}
      refs={view.refs}
      flipUrls={[drawn[n] || flip?.okUrl || null, drawn[n + 1] || flip?.badUrl || null]}
      onLight={light}
      picture={
        view.shown && live && view.scenes[at] ? (
          <StepFilm data={data} view={view} sentences={sentences} chapter={chapter} onChapter={setChapter} picked={picked} stills={drawn} onTools={setTools} />
        ) : (
          <Asleep url={url} scene={view.scenes[at]} model={model} film={hasFilm(view.scenes)} shown={!!view.shown} onLive={p.onLive} onReload={p.onReload} />
        )
      }
    />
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
  onLight,
}: Props & FilmAt & { refs: ReturnType<typeof stepRefsOf>; flipUrls: [string | null, string | null]; picture: React.ReactNode; onLight?: (partId: string | null) => void }) {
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
  // About how tall what goes beside the picture is, in px. Nothing: the picture takes the whole width. Little:
  // the sentences go beside it too, so no half of the card stands empty (Harel, 2026-12-26).
  const g = step.guide;
  const lines = rows.parts.length + rows.screws.length;
  const side = (lines && 75 + lines * 44) + (g?.tools.length ? 65 : 0) + (say(g?.check, lang) ? 75 : 0) + (g?.flip ? 200 : 0) + (refs.length && 30 + refs.length * 32) + (step.body ? 80 : 0);
  const wide = !blank && !side;
  const beside = !wide && side + shots.length * 60 < 480;
  const said = (
    <>
      {only && <p translate="no" dir="auto" className={`text-lg leading-snug font-medium ${beside ? "px-1.5" : "p-4"}`}>{only}</p>}
      {many && (
        <ol className={`divide-y divide-line ${beside ? "overflow-hidden rounded-xl border border-line" : ""}`}>
          {shots.map((s, i) => {
            const on = i === chapter.at;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => {
                    setChapter({ at: i, n: chapter.n + 1 });
                    if (!live) onLive();
                  }}
                  aria-current={on ? "step" : undefined}
                  className={`press flex min-h-12 w-full items-start gap-3 border-l-4 px-3 py-2.5 text-left transition-colors ${on ? "border-accent bg-accent/8" : "border-transparent hover:bg-raised"}`}
                >
                  <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${on ? "bg-accent text-white" : "bg-raised text-fg-2"}`}>{i + 1}</span>
                  <span translate="no" dir="auto" className={`min-w-0 flex-1 leading-snug ${on ? "text-lg font-semibold" : "text-base text-fg-2"}`}>{say(s.text, lang)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
  return (
    <div className="@container border-t border-line">
      <div className={blank || wide ? "" : "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_20rem] @5xl:grid-cols-[minmax(0,1fr)_26rem] @6xl:grid-cols-[minmax(0,1fr)_32rem]"}>
        <div className={blank ? "hidden" : `min-w-0 ${wide ? "" : "@3xl:border-r @3xl:border-line"}`}>
          {/* Dark in the light look too, live or not, so a picture doesn't change as it wakes. */}
          <div data-shot={step.id} style={{ background: SHOT_BACK }} className={`relative aspect-[4/3] w-full overflow-hidden sm:aspect-[16/10] [&_canvas]:bg-transparent! ${wide ? "sm:max-h-[60vh]" : ""}`}>
            {picture}
          </div>
          {!beside && said}
        </div>
        <div className={`space-y-4 ${wide && !inner?.systemId ? "" : "p-3"} ${blank ? "" : wide ? "border-t border-line" : "max-@3xl:border-t max-@3xl:border-line"}`}>
          {beside && said}
          {inner?.systemId && (
            <button className="btn-primary h-14 w-full justify-center px-4 text-lg" onClick={() => onOpen(inner)}>
              Open {inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId)} →
            </button>
          )}
          {side > 0 && <StepSide book={book} rows={rows} step={step} refs={refs} done={done} canWork={canWork} flipUrls={flipUrls} onStep={onStep} onLight={onLight} />}
        </div>
      </div>
    </div>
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
        className={`press inline-flex h-10 items-center gap-1.5 rounded-md px-3 font-semibold active:scale-[0.98] sm:px-4 ${done ? "bg-emerald-500/15 text-emerald-600" : "border border-emerald-600/60 text-emerald-600 hover:bg-emerald-500/10"}`}
      >
        ✓ <span>Done</span>
      </button>
      {done && step.tick && (
        // On a phone the name over the time: in one line they left the title a word wide.
        <span className="flex max-w-24 flex-col items-end text-[0.6875rem] text-subtle sm:max-w-none sm:flex-row sm:gap-1">
          <span translate="no" className="max-w-full truncate">{step.tick.by ?? "Someone"}</span>
          <span className="max-sm:hidden">·</span>
          <LocalTime at={step.tick.at} />
        </span>
      )}
    </span>
  );
}
