"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { SceneTools, ViewerModel } from "@/components/dashboard/ModelCanvas";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { itemKey } from "@/lib/assembly/copies";
import type { Place } from "@/lib/assembly/groups";
import { say, shotsOf } from "@/lib/assembly/guide";
import type { Readiness } from "@/lib/assembly/ready";
import { earlierKeys, standsFor, stepKeys, stepRefsOf, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyStep } from "@/lib/data/assembly";
import { Progress } from "./Progress";
import { ReadyLine } from "./ReadyLine";
import { StepPicture } from "./StepPicture";
import { lostParts, StepSide } from "./StepSide";
import { useFillStills, useStills } from "./stills";
import { useStepView } from "./stepView";

type Props = {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  place: Place;
  list: AssemblyStep[];
  step: AssemblyStep;
  index: number;
  model: ViewerModel | null | undefined;
  onReload?: () => void;
  live: number | null; // which of its pictures is the live 3D
  onLive: (n: number) => void;
  done: boolean;
  canTick: boolean;
  canWork: boolean;
  robotId: string | null; // set for who writes steps: their browser keeps the stills a step has none of yet
  approve: React.ReactNode; // on a draft
  onTick: (done: boolean) => void;
  onMissing: () => void;
  onKit: () => void;
  onStep: (id: string) => void;
  onOpen: (p: Place) => void;
  tools: React.ReactNode;
};

// One step: its pictures under each other, each with what to do in it, and what goes with them beside.
export function StepCard(p: Props) {
  const { book, data, ready, list, step, index, done, canTick } = p;
  const lang = useLang();
  const inner = standsFor(step);
  const box = useRef<HTMLElement>(null);
  const near = useNear(box);
  return (
    <article ref={box} id={`step-${step.id}`} className={`scroll-mt-32 overflow-hidden rounded-lg border bg-surface lg:scroll-mt-20 ${step.critical ? "border-rose-500/70" : done ? "border-emerald-500/40" : "border-line"}`}>
      {p.tools}
      <header className={`flex items-center gap-3 px-3 py-2.5 ${step.critical ? "bg-rose-500/10" : ""}`}>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold tabular-nums ${done ? "bg-emerald-500 text-white" : "bg-raised text-fg"}`}>{index + 1}</span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg leading-tight font-semibold">
            {inner && <Icon name={inner.sub ? "layers" : "cube"} className="mr-1.5 inline h-4 w-4 align-[-2px] text-fg-2" />}
            <span translate="no" dir="auto">{stepTitle(book, step, lang)}</span>
          </h2>
          {step.draft && <p className="text-xs font-bold text-amber-600">Draft · only the CAD Team sees it</p>}
          {step.critical && <p className="text-xs font-bold text-rose-600">⚠ Critical step</p>}
          {!step.draft && <ReadyLine step={step} list={list} ready={ready} done={done} onMissing={p.onMissing} />}
          {p.tools && lostParts(data, step) && <p className="text-xs font-semibold text-amber-600">CAD changed: some of its parts left the BOM. Edit it to check.</p>}
        </div>
        {step.draft ? p.approve : inner && !canTick ? <Progress {...book.progress(inner)} /> : <DoneButton step={step} done={done} canTick={canTick} onTick={p.onTick} />}
      </header>
      {near ? <Near {...p} /> : <Far {...p} />}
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

function Near(p: Props) {
  const { book, data, place, list, step, model, robotId, live } = p;
  const view = useStepView(book, data, place, list, step, model);
  const [tools, setTools] = useState<SceneTools | null>(null);
  const flip = step.guide?.flip;
  const urls = useStills(tools, [
    ...view.scenes.map((scene, i) => ({ scene, url: view.shots[i].imageUrl })),
    ...(view.flip ? [{ scene: view.flip.ok, url: flip?.okUrl }, { scene: view.flip.bad, url: flip?.badUrl }] : []),
  ]);
  useFillStills(robotId, step, urls);
  const n = view.shots.length;
  return (
    <Body
      {...p}
      refs={view.refs}
      flipUrls={[urls[n] ?? null, urls[n + 1] ?? null]}
      picture={(i) => <StepPicture data={data} view={view} shot={i} url={urls[i] ?? null} live={live === i} model={model} onLive={() => p.onLive(i)} onReload={p.onReload} onTools={setTools} />}
    />
  );
}

function Far(p: Props) {
  const { book, list, step } = p;
  const refs = useMemo(() => stepRefsOf(book, list, step), [book, list, step]);
  const flip = step.guide?.flip;
  return (
    <Body
      {...p}
      refs={refs}
      flipUrls={[flip?.okUrl ?? null, flip?.badUrl ?? null]}
      // eslint-disable-next-line @next/next/no-img-element
      picture={(_, url) => url && <img src={url} alt="" loading="lazy" className="h-full w-full object-contain" />}
    />
  );
}

function Body({ book, data, ready, list, step, index, model, done, canWork, onKit, onStep, onOpen, refs, flipUrls, picture }: Props & { refs: ReturnType<typeof stepRefsOf>; flipUrls: [string | null, string | null]; picture: (i: number, url: string | null | undefined) => React.ReactNode }) {
  const lang = useLang();
  const inner = standsFor(step);
  // Nothing drawn yet at this point of the build ("Clear the bench"): words only, no empty picture.
  const drawn = useMemo(() => new Set(model?.placements.map((x) => x.k)), [model]);
  const blank = useMemo(
    () => !!model && !step.guide?.shots.length && !step.imageUrl && ![...stepKeys(book, step), ...earlierKeys(book, list, index), ...refs.flatMap((x) => x.keys)].some((k) => drawn.has(itemKey(k))),
    [model, drawn, book, list, step, index, refs],
  );
  const shots = blank ? [] : shotsOf(step);
  return (
    <div className="@container border-t border-line">
      <div className={blank ? "" : "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_19rem]"}>
        <ol className={blank ? "hidden" : "min-w-0 @3xl:border-r @3xl:border-line"}>
          {shots.map((s, i) => {
            const sentence = say(s.text, lang);
            return (
              <li key={s.id} className={i ? "border-t border-line" : ""}>
                {/* White like a printed page, live or not, so a picture doesn't change its look as it wakes. */}
                <div data-shot={`${step.id}:${i}`} className="relative aspect-[4/3] bg-[#f4f5f8] sm:aspect-[16/10] [&_canvas]:[background:#f4f5f8]!">
                  {picture(i, s.imageUrl)}
                </div>
                {(sentence || shots.length > 1) && (
                  <div className="flex gap-3 border-t border-line p-3">
                    {shots.length > 1 && <span className="shrink-0 rounded bg-raised px-2 py-0.5 text-sm font-bold tabular-nums self-start">{`${i + 1}/${shots.length}`}</span>}
                    <p translate="no" dir="auto" className="min-w-0 flex-1 text-lg leading-snug font-medium">{sentence}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        <div className={`space-y-4 p-3 ${blank ? "" : "max-@3xl:border-t max-@3xl:border-line"}`}>
          {inner?.systemId && (
            <button className="btn-primary h-10 px-4" onClick={() => onOpen(inner)}>
              Open {inner.sub ? book.subName(inner.systemId, inner.sub) : book.systemName(inner.systemId)} →
            </button>
          )}
          <StepSide book={book} data={data} ready={ready} step={step} refs={refs} done={done} canWork={canWork} flipUrls={flipUrls} onKit={onKit} onStep={onStep} />
        </div>
      </div>
    </div>
  );
}

// One tap: done, with who and when; another tap takes it back.
function DoneButton({ step, done, canTick, onTick }: { step: AssemblyStep; done: boolean; canTick: boolean; onTick: (done: boolean) => void }) {
  if (!canTick && !done) return null;
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5">
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        disabled={!canTick}
        onClick={() => onTick(!done)}
        className={`press inline-flex h-10 items-center gap-1.5 rounded-md px-4 font-semibold active:scale-[0.98] ${done ? "bg-emerald-500/15 text-emerald-600" : "bg-emerald-600 text-white hover:bg-emerald-700"}`}
      >
        ✓ <span>Done</span>
      </button>
      {done && step.tick && (
        <span className="text-[0.6875rem] text-subtle">
          <span translate="no">{step.tick.by ?? "Someone"}</span> · <LocalTime at={step.tick.at} />
        </span>
      )}
    </span>
  );
}
