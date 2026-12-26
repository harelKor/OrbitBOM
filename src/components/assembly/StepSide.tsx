"use client";

import { useMemo, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useLang } from "@/components/shell/Hebrew";
import { FindButton } from "@/components/map/FindButton";
import { SHOT_BACK } from "@/components/viewer/shots";
import { Icon } from "@/components/ui/Icon";
import { itemKey } from "@/lib/assembly/copies";
import { rowsOf } from "@/lib/assembly/copySizes";
import { isFastener, screwSize } from "@/lib/assembly/fastenerSize";
import { say } from "@/lib/assembly/guide";
import { whereText, type Need, type Readiness } from "@/lib/assembly/ready";
import { standsFor, stepKeys, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { Thumb } from "./PartSearch";
import { RealScrew, ScreenSizeWindow, useScreenSize } from "./RealScrew";
import type { StepView } from "./stepView";
import { useTicks } from "./useTicks";

// What goes with a step's pictures, always in the same order (Harel, 2026-12-26): its parts and screws to
// check off, tools, what to check, right and wrong, and the note.

type Row = AssemblyPart & { waits: { here: number; copies: number; where: string } | null; needs: Need[] };

export function useStepParts(book: Book, data: AssemblyData, ready: Readiness, step: AssemblyStep, done: boolean) {
  return useMemo(() => {
    if (standsFor(step)) return { screws: [] as Row[], parts: [] as Row[] };
    // A step in the robot's own column can take one part from several systems: one line for them.
    const needKey = (p: AssemblyPart) => (step.systemId ? p.id : `${p.key}|${p.name}`);
    const needs = new Map<string, Need[]>();
    if (ready.known) for (const x of ready.step(step).needs) needs.set(needKey(x.part), [...(needs.get(needKey(x.part)) ?? []), x]);
    const rows = rowsOf(data, stepKeys(book, step), step.systemId).map(({ part: p, copies }): Row => {
      const mine = needs.get(needKey(p)) ?? [];
      // How many of the copies this step takes are here (the robot's column can take one part from
      // several systems). Nothing once it's done.
      const short = done ? undefined : mine.find((n) => n.short);
      return { ...p, qty: copies ?? p.qty, needs: mine, waits: short ? { here: mine.reduce((s, n) => s + n.here, 0), copies: mine.reduce((s, n) => s + n.copies, 0), where: whereText(short.where) } : null };
    });
    return { screws: rows.filter((r) => isFastener(r.name)), parts: rows.filter((r) => !isFastener(r.name)) };
  }, [book, data, ready, step, done]);
}

// What the step takes, as a list to check off before starting (Harel, 2026-12-26: "a checklist to check
// that each part is there"): the big box is "it's here"; one that isn't yet says where it is instead.
// The ticks are this device's own. A tap on the part opens its window, the mouse on it lights it up in the 3D.
function Checklist({ step, rows, done, onLight }: { step: AssemblyStep; rows: { parts: Row[]; screws: Row[] }; done: boolean; onLight?: (partId: string | null) => void }) {
  const [ticks, setTicks] = useTicks(`kit:${step.id}`);
  const [pxPerMm, setPxPerMm] = useScreenSize();
  const [sizing, setSizing] = useState(false);
  const all = [...rows.parts, ...rows.screws];
  if (!all.length) return null;
  // The count is part of the tick: when the step takes more than before, it asks again.
  const idOf = (r: Row) => `${r.id}:${r.qty}`;
  const isIn = (r: Row) => r.needs.length > 0 && r.needs.every((n) => n.inRobot >= n.copies);
  const have = (r: Row) => done || isIn(r) || (!r.waits && ticks.has(idOf(r)));
  const count = all.filter(have).length;
  const here = all.filter((r) => !have(r) && !r.waits);
  const full = count === all.length;
  const row = (r: Row) => {
    const on = have(r);
    const inRobot = isIn(r);
    const place = r.needs.find((n) => n.part.stock.place && !n.part.stock.sent)?.part.stock.place;
    return (
      <li key={r.id} onPointerEnter={(e) => e.pointerType === "mouse" && onLight?.(r.id)} onPointerLeave={() => onLight?.(null)}>
        <div className={`flex items-center gap-2 rounded-lg px-1.5 py-1 transition-colors ${on ? "bg-emerald-500/8" : r.waits ? "bg-amber-500/8" : "hover:bg-raised"}`}>
          {r.waits ? (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center text-amber-600 pointer-coarse:h-9 pointer-coarse:w-9" title="Not here yet">
              <Icon name="clock" className="h-5 w-5" />
            </span>
          ) : (
            <button
              type="button"
              role="checkbox"
              aria-checked={on}
              aria-label={r.name}
              disabled={done || inRobot}
              onClick={() => setTicks([idOf(r)], !on)}
              className="press flex h-7 w-7 shrink-0 items-center justify-center pointer-coarse:h-9 pointer-coarse:w-9"
            >
              <span className={`flex h-6 w-6 items-center justify-center rounded-md border-2 transition-colors ${on ? (inRobot ? "border-purple-500 bg-purple-500 text-white" : "border-emerald-600 bg-emerald-600 text-white") : "border-line-strong bg-surface"}`}>
                {on && <Icon name="check" className="h-4 w-4 animate-pop" />}
              </span>
            </button>
          )}
          <button type="button" onClick={() => void openPartWindow(r.id)} className="press flex min-w-0 flex-1 items-center gap-2 text-left pointer-coarse:min-h-10">
            <Thumb url={r.thumbUrl} />
            <span className="min-w-0 flex-1">
              <span translate="no" className={`line-clamp-2 text-[0.9375rem] leading-tight ${on ? "text-muted" : "font-medium"}`}>{r.name}</span>
              {r.waits ? (
                <span className="block truncate text-xs font-semibold text-amber-600">
                  <span>{`${r.waits.here} of ${r.waits.copies} here`}</span> · <span>{r.waits.where}</span>
                </span>
              ) : inRobot ? (
                <span className="block text-xs font-semibold text-purple-600">In Robot</span>
              ) : (
                r.number && <span className="block truncate font-mono text-[0.6875rem] text-subtle">{r.number}</span>
              )}
            </span>
            <span className={`shrink-0 text-lg font-bold tabular-nums ${on ? "text-muted" : ""}`}>×{r.qty}</span>
          </button>
          {!on && !r.waits && <FindButton placeId={place} />}
        </div>
        {pxPerMm && screwSize(r.name) && (
          <div className="my-1 ml-10 w-fit rounded bg-white p-1.5">
            <RealScrew name={r.name} pxPerMm={pxPerMm} />
          </div>
        )}
      </li>
    );
  };
  return (
    <section className="rounded-xl border border-line p-2">
      <div className="flex min-h-8 items-center gap-2 px-1.5">
        <h3 className="font-semibold">Parts check</h3>
        <span className={`rounded-full px-2 text-xs font-bold tabular-nums ${full ? "bg-emerald-500/15 text-emerald-600" : "bg-raised text-fg-2"}`}>{`${count}/${all.length}`}</span>
        <span className="flex-1" />
        {!done && here.length > 1 && (
          <button type="button" className="press rounded px-1.5 text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={() => setTicks(here.map(idOf), true)}>
            All here
          </button>
        )}
        {!done && !here.length && all.some((r) => ticks.has(idOf(r))) && (
          <button type="button" className="press rounded px-1.5 text-xs font-semibold text-muted hover:bg-raised pointer-coarse:min-h-9" onClick={() => setTicks(all.map(idOf), false)}>
            Clear ticks
          </button>
        )}
      </div>
      <div className="mx-1.5 mt-1 mb-2 h-1 overflow-hidden rounded-full bg-raised">
        <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${(count / all.length) * 100}%` }} />
      </div>
      <ul className="space-y-1">{rows.parts.map(row)}</ul>
      {rows.screws.length > 0 && (
        <>
          <div className="mt-2 mb-1 flex items-center justify-between gap-2 px-1.5">
            <h4 className="label mb-0">Screws</h4>
            {rows.screws.some((r) => screwSize(r.name)) && (
              <button type="button" className="press rounded px-1.5 text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={() => setSizing(true)}>
                {pxPerMm ? "Set real size" : "Show at real size"}
              </button>
            )}
          </div>
          <ul className="space-y-1">{rows.screws.map(row)}</ul>
        </>
      )}
      {sizing && <ScreenSizeWindow value={pxPerMm} onSave={setPxPerMm} onClose={() => setSizing(false)} />}
    </section>
  );
}

export function Tools({ tools }: { tools: string[] }) {
  if (!tools.length) return null;
  return (
    <section>
      <h3 className="label">Tools</h3>
      <ul className="flex flex-wrap gap-1.5">
        {tools.map((t) => (
          <li key={t} className="flex items-center gap-1.5 rounded-md bg-raised px-2 py-1 text-sm font-medium">
            <Icon name="wrench" className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span translate="no" dir="auto">{t}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CheckLine({ step }: { step: AssemblyStep }) {
  const text = say(step.guide?.check, useLang());
  if (!text) return null;
  return (
    <section className="rounded-md bg-emerald-500/10 px-3 py-2">
      <h3 className="text-xs font-semibold text-emerald-600">Check before you continue</h3>
      <p translate="no" dir="auto" className="mt-0.5 text-[0.9375rem]">{text}</p>
    </section>
  );
}

// The same part right and turned over, side by side.
export function RightWrong({ step, urls }: { step: AssemblyStep; urls: [string | null, string | null] }) {
  const lang = useLang();
  const f = step.guide?.flip;
  if (!f) return null;
  return (
    <section className="grid grid-cols-2 gap-2">
      {([[true, f.ok, urls[0]], [false, f.bad, urls[1]]] as const).map(([ok, words, url]) => (
        <figure key={String(ok)} className={`overflow-hidden rounded-md border-2 ${ok ? "border-emerald-500" : "border-rose-500"}`}>
          <div className="aspect-[16/10]" style={{ background: SHOT_BACK }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {url && <img src={url} alt="" className="h-full w-full object-contain" />}
          </div>
          <figcaption className="px-2 py-1.5 text-sm">
            <span className={`font-bold ${ok ? "text-emerald-600" : "text-rose-600"}`}>
              {ok ? "✓" : "✕"} <span>{ok ? "Right way" : "Wrong way"}</span>
            </span>{" "}
            <span translate="no" dir="auto">{say(words, lang)}</span>
          </figcaption>
        </figure>
      ))}
    </section>
  );
}

export function StepSide({
  book,
  data,
  ready,
  step,
  refs,
  done,
  flipUrls,
  onStep,
  onLight,
}: {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  step: AssemblyStep;
  refs: StepView["refs"]; // earlier steps it brings in whole
  done: boolean;
  flipUrls: [string | null, string | null];
  onStep: (id: string) => void;
  onLight?: (partId: string | null) => void;
}) {
  const lang = useLang();
  const rows = useStepParts(book, data, ready, step, done);
  return (
    <div className="space-y-4">
      <Checklist step={step} rows={rows} done={done} onLight={onLight} />
      <Tools tools={step.guide?.tools ?? []} />
      <CheckLine step={step} />
      <RightWrong step={step} urls={flipUrls} />
      {refs.length > 0 && (
        <section>
          <h3 className="label">Brings in</h3>
          <ul className="space-y-1 text-[0.9375rem]">
            {refs.map((r) => (
              <li key={r.step.id}>
                <button type="button" onClick={() => onStep(r.step.id)} className="press flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-raised pointer-coarse:min-h-9">
                  <span className="h-3.5 w-3.5 shrink-0 rounded-sm" style={{ background: r.color }} />
                  <span className="shrink-0 font-semibold tabular-nums">Step {r.n}</span>
                  <span translate="no" className="min-w-0 flex-1 truncate text-fg-2">{stepTitle(book, r.step, lang)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {step.body && (
        <section>
          <h3 className="label">Note</h3>
          <p translate="no" dir="auto" className="text-[0.9375rem] leading-relaxed whitespace-pre-wrap">{step.body}</p>
        </section>
      )}
    </div>
  );
}

// Some of a step's parts left the BOM since it was written.
export const lostParts = (data: AssemblyData, step: AssemblyStep) => {
  const keys = new Set(data.parts.map((p) => p.key));
  return step.kind === "step" && step.partKeys.some((k) => !keys.has(itemKey(k)));
};
