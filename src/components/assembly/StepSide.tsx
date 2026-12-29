"use client";

import { useMemo, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { SHOT_BACK } from "@/components/viewer/shots";
import { Icon } from "@/components/ui/Icon";
import { itemKey, lostItems } from "@/lib/assembly/copies";
import { rowsOf } from "@/lib/assembly/copySizes";
import { isFastener } from "@/lib/assembly/fastenerSize";
import { say } from "@/lib/assembly/guide";
import { whereText, type Need, type Readiness } from "@/lib/assembly/ready";
import { oneNeed } from "@/lib/assembly/partsList";
import { standsFor, stepKeys, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import { PartPeek } from "./PartPeek";
import { Thumb } from "./PartSearch";
import type { StepView } from "./stepView";
import { useTicks } from "./useTicks";

// What goes with a step's pictures, always in the same order (Harel, 2026-12-26): its parts and screws to
// check off, tools, what to check, right and wrong, and the note.

type Row = AssemblyPart & { waits: string | null; needs: Need[] };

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
      return { ...p, qty: copies ?? p.qty, needs: mine, waits: short ? whereText(short.where) : null };
    });
    return { screws: rows.filter((r) => isFastener(r.name)), parts: rows.filter((r) => !isFastener(r.name)) };
  }, [book, data, ready, step, done]);
}

// What the step takes, as a list to check off before starting (Harel, 2026-12-26: "a checklist to check
// that each part is there"): the big box is "it's here"; one that isn't yet says where it is instead.
// The ticks are this device's own. The rest about a part is in its small window (PartPeek); the mouse on it
// lights it up in the 3D.
function Checklist({ step, rows, done, canWork, onLight }: { step: AssemblyStep; canWork: boolean; rows: { parts: Row[]; screws: Row[] }; done: boolean; onLight?: (partId: string | null) => void }) {
  const [ticks, setTicks] = useTicks(`kit:${step.id}`);
  const [peek, setPeek] = useState<string | null>(null);
  const all = [...rows.parts, ...rows.screws];
  if (!all.length) return null;
  // The count is part of the tick: when the step takes more than before, it asks again.
  const idOf = (r: Row) => `${r.id}:${r.qty}`;
  const isIn = (r: Row) => r.needs.length > 0 && r.needs.every((n) => n.inRobot >= n.copies);
  const have = (r: Row) => done || isIn(r) || (!r.waits && ticks.has(idOf(r)));
  const count = all.filter(have).length;
  const here = all.filter((r) => !have(r) && !r.waits);
  const full = count === all.length;
  const peeked = all.find((r) => r.id === peek);
  // Its name, how many, and where it is only when it isn't here (Harel, 2026-12-26). Screws have no picture.
  const row = (r: Row, isScrew: boolean) => {
    const on = have(r);
    const inRobot = isIn(r);
    return (
      <li key={r.id} onPointerEnter={(e) => e.pointerType === "mouse" && onLight?.(r.id)} onPointerLeave={() => onLight?.(null)} className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-raised">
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
        <button type="button" onClick={() => setPeek(r.id)} className="press flex min-h-7 min-w-0 flex-1 items-center gap-2 text-left pointer-coarse:min-h-10">
          {!isScrew && <Thumb url={r.thumbUrl} />}
          <span className="min-w-0 flex-1">
            <span translate="no" className={`line-clamp-2 text-[0.9375rem] leading-tight ${on ? "text-muted" : "font-medium"}`}>{r.name}</span>
            {r.waits && <span className="block truncate text-xs font-semibold text-amber-600 first-letter:uppercase">{r.waits}</span>}
          </span>
          <span className={`shrink-0 text-lg font-bold tabular-nums ${on ? "text-muted" : ""}`}>×{r.qty}</span>
        </button>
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
      <ul className="space-y-1">{rows.parts.map((r) => row(r, false))}</ul>
      {rows.screws.length > 0 && (
        <>
          <h4 className="label mt-2 mb-1 px-1.5">Screws</h4>
          <ul>{rows.screws.map((r) => row(r, true))}</ul>
        </>
      )}
      {peeked && <PartPeek part={peeked} qty={peeked.qty} need={done ? null : oneNeed(peeked.needs)} canWork={canWork} onClose={() => setPeek(null)} />}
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

// The same part right and turned over, side by side; pressed, one opens big (Harel, 2026-12-26).
export function RightWrong({ step, urls }: { step: AssemblyStep; urls: [string | null, string | null] }) {
  const lang = useLang();
  const [big, setBig] = useState<0 | 1 | null>(null);
  const f = step.guide?.flip;
  if (!f) return null;
  const words = (i: 0 | 1) => <span translate="no" dir="auto">{say(i ? f.bad : f.ok, lang)}</span>;
  const head = (i: 0 | 1) => (
    <span className={`font-bold ${i ? "text-rose-600" : "text-emerald-600"}`}>
      {i ? "✕" : "✓"} <span>{i ? "Wrong way" : "Right way"}</span>
    </span>
  );
  return (
    <section className="grid grid-cols-2 gap-2">
      {([0, 1] as const).map((i) => (
        <button key={i} type="button" disabled={!urls[i]} onClick={() => setBig(i)} className={`press flex flex-col overflow-hidden rounded-md border-2 text-left enabled:hover:brightness-110 ${i ? "border-rose-500" : "border-emerald-500"}`}>
          <span className="block aspect-[16/10] w-full" style={{ background: SHOT_BACK }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {urls[i] && <img src={urls[i]} alt="" className="h-full w-full object-contain" />}
          </span>
          <span className="block px-2 py-1.5 text-sm">
            {head(i)} {words(i)}
          </span>
        </button>
      ))}
      {big !== null && urls[big] && (
        <Dialog open onClose={() => setBig(null)} width="w-[min(70rem,calc(100vw-2rem))]" title={head(big)}>
          <div className={`overflow-hidden rounded-lg border-2 ${big ? "border-rose-500" : "border-emerald-500"}`} style={{ background: SHOT_BACK }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urls[big]} alt="" className="mx-auto max-h-[68vh] w-full object-contain" />
          </div>
          <p className="mt-3 text-lg font-medium">{words(big)}</p>
        </Dialog>
      )}
    </section>
  );
}

export function StepSide({
  book,
  rows,
  step,
  refs,
  done,
  canWork,
  flipUrls,
  onStep,
  onLight,
}: {
  book: Book;
  rows: { parts: Row[]; screws: Row[] };
  step: AssemblyStep;
  refs: StepView["refs"]; // earlier steps it brings in whole
  done: boolean;
  canWork: boolean;
  flipUrls: [string | null, string | null];
  onStep: (id: string) => void;
  onLight?: (partId: string | null) => void;
}) {
  const lang = useLang();
  return (
    <div className="space-y-4">
      <Checklist step={step} rows={rows} done={done} canWork={canWork} onLight={onLight} />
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

// Some of a step's parts, or the very copies it takes, left CAD since it was written.
export const lostParts = (data: AssemblyData, step: AssemblyStep, copies?: ReadonlyMap<string, readonly string[]>) => {
  // A sub-assembly's parts that left the BOM are let go of by themselves (makeBook); its copies aren't.
  const inBom = new Set(data.parts.map((p) => p.key));
  if (step.kind === "step") return lostItems(step.partKeys, inBom, copies).length > 0;
  const held = (data.subItems ?? []).flatMap((x) => (step.kind === "sub" && x.systemId === step.systemId && x.code === step.subRef && inBom.has(itemKey(x.item)) ? [x.item] : []));
  return lostItems(held, inBom, copies).length > 0;
};
