"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { LoadFailed } from "@/components/dashboard/LoadFailed";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { SHOT_BACK } from "@/components/viewer/shots";
import { covers } from "@/lib/assembly/copies";
import type { Place } from "@/lib/assembly/groups";
import { say, shotsOf } from "@/lib/assembly/guide";
import { readAt, scrollFor, type Page } from "@/lib/assembly/reading";
import type { Readiness } from "@/lib/assembly/ready";
import { stepKeys, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { StillShot } from "./ShotStage";
import { StepCanvas } from "./StepCanvas";
import { DARK, StepFilm, type Chapter } from "./StepFilm";
import { useStepParts } from "./StepSide";
import { oldFlip, oldStill, useFillStills, useStills } from "./stills";
import { partOf, useStepView, type StepView } from "./stepView";
import { Flyers, makeFeed, Tray, TurnSign } from "./Tray";
import { usePageScroll } from "./usePageScroll";

// A job read with one 3D that stays (plan/assembly-build-map.md, Harel 2027-01-01): beside the steps on a PC,
// over them on a phone. Scrolling the steps moves it: the sentence on the reading line is what it shows, and
// the camera glides from one to the next as it is the same view all along. Play goes on through the whole job.

// Where the reader is: a step, its sentence, and a count that grows each time it is to play (again).
export type Spot = { id: string; at: number; n: number };
export type Reader = {
  spot: Spot | null;
  go: (id: string, at?: number, opts?: { quiet?: boolean }) => void; // scrolls there and plays it; `quiet`: only shows it
  next: () => boolean; // on to the next sentence; false at the job's last
  run: boolean; // it goes on by itself through the job
  setRun: (run: boolean) => void;
  top: () => number; // px from the top of the screen to where the steps are read
};

const sayings = (root: HTMLElement | null) => [...(root?.querySelectorAll<HTMLElement>("[data-say]") ?? [])];
const placeOf = (el: HTMLElement) => ({ id: el.dataset.say!, at: Number(el.dataset.at) });

export function useReader(root: React.RefObject<HTMLElement | null>, stage: React.RefObject<HTMLDivElement | null>, on: boolean): Reader {
  const [spot, setSpot] = useState<Spot | null>(null);
  const [run, setRun] = useState(false);
  // Scrolling there by itself: what passes the line on the way isn't read.
  const going = useRef<{ to: number; until: number } | null>(null);
  const top = useCallback(() => {
    const el = stage.current;
    if (!el || !root.current) return 60;
    // Over the steps (a phone) or beside them.
    const over = root.current.getBoundingClientRect().left < el.getBoundingClientRect().left + el.offsetWidth / 2;
    return parseFloat(getComputedStyle(el).top) + (over ? el.offsetHeight : 0);
  }, [root, stage]);
  const page = useCallback((): { els: HTMLElement[]; page: Page } => {
    const els = sayings(root.current);
    const t = top();
    return {
      els,
      page: { tops: els.map((e) => e.getBoundingClientRect().top + window.scrollY), line: t + (window.innerHeight - t) * 0.18, most: document.documentElement.scrollHeight - window.innerHeight },
    };
  }, [root, top]);
  const read = useCallback(() => {
    const { els, page: p } = page();
    const i = readAt(p, window.scrollY);
    const now = i < 0 ? null : placeOf(els[i]);
    setSpot((was) => (was?.id === now?.id && was?.at === now?.at ? was : now && { ...now, n: (was?.n ?? 0) + 1 }));
  }, [page]);
  const go = useCallback<Reader["go"]>(
    (id, at = 0, { quiet = false } = {}) => {
      setSpot((was) => ({ id, at, n: (was?.n ?? 0) + (quiet ? 0 : 1) }));
      const { els, page: p } = page();
      const i = els.findIndex((e) => e.dataset.say === id && Number(e.dataset.at) === at);
      if (i < 0) return;
      const to = scrollFor(p, i);
      if (Math.abs(to - window.scrollY) < 2) return;
      going.current = { to, until: performance.now() + 1500 };
      window.scrollTo({ top: to, behavior: "smooth" });
    },
    [page],
  );
  const next = useCallback(() => {
    const all = sayings(root.current).map(placeOf);
    const i = all.findIndex((x) => x.id === spot?.id && x.at === spot.at);
    if (i < 0 || !all[i + 1]) return false;
    go(all[i + 1].id, all[i + 1].at);
    return true;
  }, [root, spot, go]);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const scrolled = () => {
      const g = going.current;
      if (g && performance.now() < g.until && Math.abs(window.scrollY - g.to) > 2) return;
      going.current = null;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    // Scrolled by hand: the reader leads from here.
    const byHand = (e: Event) => {
      if (e instanceof WheelEvent && e.ctrlKey) return;
      going.current = null;
      setRun(false);
    };
    const keys = (e: KeyboardEvent) => ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End"].includes(e.key) && !(e.target instanceof HTMLInputElement) && byHand(e);
    frame = requestAnimationFrame(read);
    window.addEventListener("scroll", scrolled, { passive: true });
    window.addEventListener("wheel", byHand, { passive: true });
    window.addEventListener("touchmove", byHand, { passive: true });
    window.addEventListener("keydown", keys);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scrolled);
      window.removeEventListener("wheel", byHand);
      window.removeEventListener("touchmove", byHand);
      window.removeEventListener("keydown", keys);
    };
  }, [on, read]);
  // The step being read was closed or ticked off: whichever is on the line now.
  useEffect(() => {
    if (!on || !spot || going.current) return;
    if (!sayings(root.current).some((e) => e.dataset.say === spot.id)) {
      const f = requestAnimationFrame(read);
      return () => cancelAnimationFrame(f);
    }
  });
  return { spot, go, next, run, setRun, top };
}

const SETTLES = 130; // ms a step is on the line before the 3D turns to it: a quick scroll passes many

// The spot the 3D shows: sentences of the step it is on at once, another step's once the scrolling slows.
function useSettled(spot: Spot | null): Spot | null {
  const [shown, setShown] = useState(spot);
  const same = shown?.id === spot?.id;
  if (same && shown !== spot) setShown(spot);
  useEffect(() => {
    if (same) return;
    const t = setTimeout(() => setShown(spot), SETTLES);
    return () => clearTimeout(t);
  }, [same, spot]);
  return shown;
}

export function ReaderStage({
  book,
  data,
  ready,
  place,
  list,
  steps,
  model,
  reader,
  stage,
  robotId,
  canWork,
  isDone,
  pictures,
  asleep,
  onLive,
  onReload,
}: {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[]; // the whole column
  steps: AssemblyStep[]; // the ones read here
  model: ViewerModel | null | undefined;
  reader: Reader;
  stage: React.RefObject<HTMLDivElement | null>; // itself: useReader measures it
  robotId: string | null; // set for who writes steps: their browser keeps the stills a step has none of yet
  canWork: boolean;
  isDone: (s: AssemblyStep) => boolean;
  pictures: boolean; // a weak device starts with the stills
  asleep: boolean; // an editor with its own 3D is open
  onLive: () => void;
  onReload?: () => void;
}) {
  const lang = useLang();
  const spot = useSettled(reader.spot);
  const reading = steps.find((s) => s.id === spot?.id);
  const step = reading ?? steps.find((s) => !isDone(s)) ?? steps[steps.length - 1];
  const whole = !reading && steps.every(isDone); // all of it built, and folded: the finished thing
  const view = useStepView(book, data, place, list, whole ? null : step, model);
  const n = view.shots.length;
  const at = reading ? Math.min(spot!.at, n - 1) : 0;
  const count = spot?.n ?? 0;
  const chapter = useMemo<Chapter>(() => ({ at, n: count }), [at, count]);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const [idle, setIdle] = useState(false); // nothing moves: the moment to draw a missing still
  const [picked, setPicked] = useState<readonly string[] | null>(null);
  const [feed] = useState(makeFeed);
  const flip = step.guide?.flip;
  const old = !!flip && oldFlip(flip, view.sigs[n], !!robotId);
  const drawn = useStills(idle ? tools : null, [
    ...view.scenes.map((scene, i) => ({ scene, url: oldStill(view.shots[i], view.sigs[i], !!robotId) ? null : view.shots[i].imageUrl })),
    ...(view.flip ? [{ scene: view.flip.ok, url: old ? null : flip?.okUrl }, { scene: view.flip.bad, url: old ? null : flip?.badUrl }] : []),
  ]);
  useFillStills(robotId, step, drawn, view.sigs);
  const sentences = useMemo(() => view.shots.map((x) => say(x.text, lang)), [view.shots, lang]);
  const rows = useStepParts(book, data, ready, step, isDone(step));
  const own = useMemo(() => stepKeys(book, step), [book, step]);
  const mine = useMemo(() => [...view.names.keys()].filter((k) => own.some((i) => covers(i, k))), [view.names, own]);
  const partIds = useMemo(() => new Map(mine.map((k) => [k, partOf(data, k)?.id ?? ""])), [mine, data]);
  const inModel = useMemo(() => new Set(partIds.values()), [partIds]);
  const frame = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const tray = !whole && rows.parts.length + rows.screws.length > 0;
  const scene = view.scenes[at];
  const url = drawn[at] || (whole ? shotsOf(step).at(-1) : shotsOf(step)[at])?.imageUrl || null;
  const live = !!view.shown && !!scene && !pictures && !asleep;
  const { go, next, run, setRun, top } = reader;
  const stepId = step.id;
  const onChapter = useCallback((c: Chapter) => go(stepId, c.at, { quiet: c.n === count }), [go, stepId, count]);
  const film = useMemo(() => ({ run, onRun: setRun, onNext: () => next() || setRun(false), onIdle: setIdle }), [run, setRun, next]);
  // How much of the screen it takes, for cards scrolled to under it.
  useLayoutEffect(() => {
    const el = stage.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const say = () => parent.style.setProperty("--read-top", `${Math.round(top() + 8)}px`);
    say();
    const o = new ResizeObserver(say);
    o.observe(el);
    return () => o.disconnect();
  }, [stage, top]);
  return (
    <div
      ref={stage}
      className="sticky top-[calc(var(--topbar-h)+3.25rem)] z-10 -mx-3 mb-3 overflow-hidden shadow-md sm:mx-0 sm:rounded-xl lg:top-[calc(var(--topbar-h)+1rem)] @3xl:mb-0 @3xl:flex @3xl:h-[calc(100dvh-var(--topbar-h)-5rem)] @3xl:flex-col @3xl:self-start lg:@3xl:h-[calc(100dvh-var(--topbar-h)-2rem)]"
      style={{ background: SHOT_BACK }}
    >
      <div ref={frame} className="relative @3xl:flex @3xl:min-h-0 @3xl:flex-1 @3xl:flex-col">
        <div ref={box} className="relative h-[clamp(10rem,34dvh,62vw)] w-full overflow-hidden @3xl:h-auto @3xl:min-h-0 @3xl:flex-1 [&_canvas]:bg-transparent!">
          {live ? (
            <StepFilm data={data} view={view} sentences={sentences} chapter={chapter} onChapter={onChapter} picked={picked} stills={drawn} feed={feed} onTools={setTools} reader={film} />
          ) : whole && view.shown && !pictures && !asleep ? (
            <Whole view={view} data={data} />
          ) : (
            <>
              {url && scene && <StillShot url={url} scene={scene} />}
              {onReload && !url ? (
                <div className="absolute inset-0 flex items-center justify-center bg-surface p-6">
                  <LoadFailed onRetry={onReload} />
                </div>
              ) : view.shown && pictures ? (
                <button type="button" className="group absolute inset-0 flex items-center justify-center" onClick={onLive} aria-label="Show this step in 3D">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors group-hover:bg-white/25">
                    <Icon name="cube" className="h-7 w-7" />
                  </span>
                </button>
              ) : (
                !url && !asleep && <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/60">{model === null ? "No 3D model yet" : "Loading the 3D view…"}</p>
              )}
            </>
          )}
          {live && <TurnSign feed={feed} />}
        </div>
        {tray && (
          <div className="@3xl:max-h-[40%] @3xl:shrink-0 @3xl:overflow-y-auto @3xl:[scrollbar-width:thin]">
            <Tray
              key={step.id}
              data={data}
              step={step}
              rows={rows}
              done={isDone(step)}
              canWork={canWork}
              feed={live ? feed : null}
              drawn={inModel}
              slim
              onLight={(id) => setPicked(id === null || !live ? null : mine.filter((k) => partIds.get(k) === id))}
            />
          </div>
        )}
        {live && tray && <Flyers data={data} feed={feed} frameRef={frame} stageRef={box} rows={rows} />}
      </div>
    </div>
  );
}

// A job that's built: what it made, to turn by hand.
function Whole({ view, data }: { view: StepView; data: AssemblyData }) {
  const box = useRef<HTMLDivElement>(null);
  usePageScroll(box);
  const open = useCallback(
    (key: string | null) => {
      const p = key ? partOf(data, key) : undefined;
      if (p) void openPartWindow(p.id);
    },
    [data],
  );
  return (
    <div ref={box} className="absolute inset-0 [&_canvas]:[touch-action:pan-y]!" style={DARK}>
      <StepCanvas model={view.shown!} colors={view.colors} mode="cad" names={view.names} cube={false} onPick={open} />
    </div>
  );
}
