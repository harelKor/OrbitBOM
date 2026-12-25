"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import type { Place } from "@/lib/assembly/groups";
import { say } from "@/lib/assembly/guide";
import type { Readiness } from "@/lib/assembly/ready";
import { standsFor, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { KitBody } from "./KitList";
import { ReadyLine } from "./ReadyLine";
import { Player, ShotStage } from "./ShotStage";
import { StepPicture } from "./StepPicture";
import { CheckLine, RightWrong, Screws, Tools, useStepParts } from "./StepSide";
import { innerSteps } from "./Steps";
import { useStills } from "./stills";
import { useStepView } from "./stepView";

type Screen = { on: "start" } | { on: "step"; id: string; shot: number } | { on: "end" };

// Building at the bench (Harel, 2026-12-25): the whole screen, one picture at a time, big buttons.
// First the finished thing with the parts and tools to collect, last how it moves.
export function BuildMode({
  robotId,
  title,
  book,
  data,
  ready,
  place,
  list,
  model,
  onReload,
  pictures,
  onPictures,
  isDone,
  canTick,
  onTick,
  onMissing,
  onOpen,
  onClose,
}: {
  robotId: string;
  title: string;
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  model: ViewerModel | null | undefined;
  onReload?: () => void;
  pictures: boolean;
  onPictures: (on: boolean) => void;
  isDone: (s: AssemblyStep) => boolean;
  canTick: boolean;
  onTick: (s: AssemblyStep, done: boolean) => void;
  onMissing: (s: AssemblyStep) => void;
  onOpen: (p: Place | null) => void;
  onClose: (stepId?: string) => void;
}) {
  const [screen, setScreen] = useState<Screen>({ on: "start" });
  const index = screen.on === "step" ? list.findIndex((s) => s.id === screen.id) : -1;
  const step = index < 0 ? null : list[index];
  const next = list.find((s) => !isDone(s));

  // The page under it stays where it is.
  useEffect(() => {
    const el = document.documentElement;
    const was = el.style.overflow;
    el.style.overflow = "hidden";
    el.style.setProperty("--toast-b", "6rem"); // messages clear of the big buttons
    return () => {
      el.style.removeProperty("--toast-b");
      el.style.overflow = was;
    };
  }, []);

  const to = (i: number, last = false): void => {
    if (i < 0) return setScreen({ on: "start" });
    if (i >= list.length) return setScreen({ on: "end" });
    setScreen({ on: "step", id: list[i].id, shot: last ? Math.max(0, (list[i].guide?.shots.length || 1) - 1) : 0 });
  };
  const parent: Place | null = place.sub ? { systemId: place.systemId, sub: null } : null;

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Build mode" className="fixed inset-0 z-50 flex flex-col bg-surface pt-[env(safe-area-inset-top)] text-fg">
      <header className="flex items-center gap-3 border-b border-line px-3 py-2">
        <div className="min-w-0 flex-1">
          <p translate="no" className="truncate text-sm font-semibold">{title}</p>
          {step && <p className="text-xs text-muted tabular-nums">{`Step ${index + 1} of ${list.length}`}</p>}
        </div>
        <button type="button" className="btn h-10 px-3" onClick={() => onClose(step?.id)}>
          <Icon name="close" className="h-4 w-4" /> Close
        </button>
      </header>
      <div className="h-1 bg-raised">
        <div className="h-full bg-emerald-500 transition-[width]" style={{ width: `${(100 * list.filter(isDone).length) / Math.max(1, list.length)}%` }} />
      </div>
      {step && screen.on === "step" ? (
        <StepScreen
          book={book}
          data={data}
          ready={ready}
          place={place}
          list={list}
          step={step}
          model={model}
          onReload={onReload}
          pictures={pictures}
          onPictures={onPictures}
          at={screen.shot}
          done={isDone(step)}
          canTick={canTick && !innerSteps(book, step)}
          canWork={canTick}
          onShot={(shot) => setScreen({ on: "step", id: step.id, shot })}
          onBack={() => to(index - 1, true)}
          onNext={() => to(index + 1)}
          onDone={() => {
            onTick(step, true);
            to(index + 1);
          }}
          onMissing={() => onMissing(step)}
          onOpen={onOpen}
        />
      ) : (
        <Ends
          key={screen.on}
          robotId={robotId}
          end={screen.on === "end"}
          book={book}
          data={data}
          ready={ready}
          place={place}
          list={list}
          model={model}
          pictures={pictures}
          left={list.filter((s) => !isDone(s)).length}
          onStart={() => to(next ? list.indexOf(next) : 0)}
          onBack={() => to(list.length - 1, true)}
          onLeft={() => next && to(list.indexOf(next))}
          onUp={place.systemId ? () => onOpen(parent) : undefined}
          onClose={() => onClose()}
        />
      )}
    </div>,
    document.body,
  );
}

const BIG = "h-14 flex-1 justify-center text-lg active:scale-[0.98]";
const Bar = ({ children }: { children: React.ReactNode }) => <footer className="flex gap-3 border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{children}</footer>;

function StepScreen({
  book,
  data,
  ready,
  place,
  list,
  step,
  model,
  onReload,
  pictures,
  onPictures,
  at,
  done,
  canTick,
  canWork,
  onShot,
  onBack,
  onNext,
  onDone,
  onMissing,
  onOpen,
}: {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  step: AssemblyStep;
  model: ViewerModel | null | undefined;
  onReload?: () => void;
  pictures: boolean;
  onPictures: (on: boolean) => void;
  at: number;
  done: boolean;
  canTick: boolean;
  canWork: boolean;
  onShot: (i: number) => void;
  onBack: () => void;
  onNext: () => void;
  onDone: () => void;
  onMissing: () => void;
  onOpen: (p: Place) => void;
}) {
  const lang = useLang();
  const view = useStepView(book, data, place, list, step, model);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const { screws } = useStepParts(book, data, ready, step, done);
  const i = Math.min(at, view.shots.length - 1);
  const last = i === view.shots.length - 1;
  const flip = step.guide?.flip;
  const urls = useStills(tools, view.flip ? [{ scene: view.flip.ok, url: flip?.okUrl }, { scene: view.flip.bad, url: flip?.badUrl }] : []);
  const inner = standsFor(step);
  const inside = inner && innerSteps(book, step) > 0;
  const sentence = say(view.shots[i].text, lang) || (i === 0 && !step.guide?.shots.length ? step.body : "");
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative min-h-[45%] flex-1">
          <StepPicture data={data} view={view} shot={i} url={view.shots[i].imageUrl ?? null} pictures={pictures} model={model} onLive={() => onPictures(false)} onReload={onReload} onTools={setTools} />
          {view.shots.length > 1 && <span className="absolute top-2 left-2 z-10 rounded-md bg-surface/95 px-2 py-1 text-sm font-semibold tabular-nums shadow-sm">{`${i + 1} / ${view.shots.length}`}</span>}
        </div>
        <div className="space-y-4 overflow-y-auto border-line p-4 max-lg:max-h-[42%] max-lg:border-t lg:w-[26rem] lg:border-l">
          <div>
            <h2 translate="no" dir="auto" className="text-sm font-semibold text-muted">{stepTitle(book, step, lang)}</h2>
            {step.critical && <p className="text-sm font-bold text-rose-600">⚠ Critical step</p>}
            {sentence && (
              <p translate="no" dir="auto" className="mt-1 text-xl leading-snug font-semibold whitespace-pre-wrap">
                {sentence}
              </p>
            )}
            {i === 0 && <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={onMissing} />}
          </div>
          {!pictures && view.shown && <Player key={view.scenes[i].id} tools={tools} scene={view.scenes[i]} />}
          {inside && inner.systemId && (
            <button className="btn-primary h-12 px-5" onClick={() => onOpen(inner)}>
              Open {inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId)} →
            </button>
          )}
          {i === 0 && (
            <>
              <Screws rows={screws} canWork={canWork} />
              <Tools tools={step.guide?.tools ?? []} />
            </>
          )}
          {last && (
            <>
              <RightWrong step={step} urls={[urls[0] ?? null, urls[1] ?? null]} />
              <CheckLine step={step} />
            </>
          )}
        </div>
      </div>
      <Bar>
        <button className={`btn ${BIG} max-w-32`} onClick={() => (i > 0 ? onShot(i - 1) : onBack())}>
          Back
        </button>
        {/* A step that has to wait (a part on its way) doesn't hold the ones after it. */}
        {last && canTick && !done && (
          <button className="btn h-14 px-4 text-base active:scale-[0.98]" onClick={onNext}>
            Skip
          </button>
        )}
        {last && canTick && !done ? (
          <button className={`press inline-flex items-center gap-2 rounded-md bg-emerald-600 font-semibold text-white hover:bg-emerald-700 ${BIG}`} onClick={onDone}>
            ✓ <span>Done</span>
          </button>
        ) : (
          <button className={`btn-primary ${BIG}`} onClick={() => (last ? onNext() : onShot(i + 1))}>
            Next
          </button>
        )}
      </Bar>
    </>
  );
}

// The first screen (the finished thing, what to collect) and the last one (how it moves).
function Ends({
  robotId,
  end,
  book,
  data,
  ready,
  place,
  list,
  model,
  pictures,
  left,
  onStart,
  onBack,
  onLeft,
  onUp,
  onClose,
}: {
  robotId: string;
  end: boolean;
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  model: ViewerModel | null | undefined;
  pictures: boolean;
  left: number;
  onStart: () => void;
  onBack: () => void;
  onLeft: () => void;
  onUp?: () => void;
  onClose: () => void;
}) {
  const view = useStepView(book, data, place, list, null, model);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const kit = useMemo(() => [...new Set(list.flatMap((s) => s.guide?.tools ?? []))], [list]);
  // The last still written stands for the finished thing where there is no 3D.
  const still = list.flatMap((s) => [s.imageUrl, ...(s.guide?.shots.map((x) => x.imageUrl) ?? [])]).filter(Boolean).at(-1);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative min-h-[45%] flex-1 bg-surface">
          {view.shown && !pictures ? (
            <ShotStage model={view.shown} colors={view.colors} mode="cad" names={view.names} scene={null} onTools={setTools} />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            still && <img src={still} alt="" className="absolute inset-0 h-full w-full bg-[#f4f5f8] object-contain" />
          )}
        </div>
        <div className="space-y-5 overflow-y-auto border-line p-4 max-lg:max-h-[50%] max-lg:border-t lg:w-[26rem] lg:border-l">
          {end ? (
            <>
              <h2 className="text-2xl font-semibold">{left ? "Last picture" : "Finished"}</h2>
              {left > 0 ? <p>{left === 1 ? "1 step isn't done yet." : `${left} steps aren't done yet.`}</p> : <p>Every step here is done.</p>}
              <Moves tools={tools} />
            </>
          ) : (
            <>
              <h2 className="text-2xl font-semibold">What you&apos;ll build</h2>
              <Tools tools={kit} />
              {ready.known && (
                <section>
                  <h3 className="label">Collect these</h3>
                  <KitBody robotId={robotId} book={book} ready={ready} target={{ place }} />
                </section>
              )}
            </>
          )}
        </div>
      </div>
      <Bar>
        {end ? (
          <>
            <button className={`btn ${BIG} max-w-40`} onClick={onBack}>
              Back
            </button>
            {left > 0 ? (
              <button className={`btn-primary ${BIG}`} onClick={onLeft}>
                Next one
              </button>
            ) : onUp ? (
              <button className={`btn-primary ${BIG}`} onClick={onUp}>
                Keep building
              </button>
            ) : (
              <button className={`btn-primary ${BIG}`} onClick={onClose}>
                Close
              </button>
            )}
          </>
        ) : (
          <button className={`btn-primary ${BIG}`} onClick={onStart}>
            Start
          </button>
        )}
      </Bar>
    </>
  );
}

// Moves what the mechanism moves, there and back, the way Onshape's mates let it.
function Moves({ tools }: { tools: SceneTools | null }) {
  const [mates, setMates] = useState<ReturnType<SceneTools["matesList"]>>([]);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    if (!tools) return;
    let off = false;
    void tools.whenLoaded().then(() => !off && setMates(tools.matesList()));
    return () => {
      off = true;
    };
  }, [tools]);
  useEffect(() => {
    const mate = mates[0];
    if (!playing || !tools || !mate) return;
    const [lo, hi] = mate.limits ?? (mate.dof === "turn" ? [0, 0.8] : [0, 0.05]);
    const rest = tools.matesNow();
    const long = 5000;
    const began = performance.now();
    let frame = 0;
    const put = (v: number) => tools.setMates({ ...rest, [mate.id]: mate.dof === "turn" ? [v, 0] : [0, v] });
    const run = (now: number) => {
      const t = Math.min(1, (now - began) / long);
      // From where it rests to one end, to the other, and back.
      const s = Math.sin(t * 2 * Math.PI);
      put(s >= 0 ? s * hi : -s * lo);
      if (t < 1) frame = requestAnimationFrame(run);
      else {
        tools.setMates(rest);
        setPlaying(false);
      }
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [playing, mates, tools]);
  if (!mates.length) return null;
  return (
    <section className="space-y-2">
      <h3 className="label">See how it moves</h3>
      <button className="btn h-12 px-4" onClick={() => setPlaying(true)} disabled={playing}>
        <Icon name="play" className="h-4 w-4" /> Move it
      </button>
      <p className="text-sm text-muted">Then try the real one: it should move the same way, with nothing rubbing.</p>
    </section>
  );
}
