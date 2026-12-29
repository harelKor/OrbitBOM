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
import { standsFor, stepKeys, stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyData, AssemblyPart, AssemblyStep } from "@/lib/data/assembly";
import type { StepView } from "./stepView";

// What goes with a step's pictures, always in the same order (Harel, 2026-12-26): tools, what to check,
// right and wrong, and the note. Its parts and screws are in the tray under the picture (Tray.tsx).

export type TrayRow = AssemblyPart & { waits: string | null; needs: Need[] };
type Row = TrayRow;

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

// The one costly mistake that is easy to make here, in red above everything else of the step.
export function WatchOut({ step }: { step: AssemblyStep }) {
  const text = say(step.guide?.warn, useLang());
  if (!text) return null;
  return (
    <section className="flex gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2">
      <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
      <div>
        <h3 className="text-xs font-semibold text-rose-600">Watch out</h3>
        <p translate="no" dir="auto" className="mt-0.5 text-[0.9375rem] font-medium">{text}</p>
      </div>
    </section>
  );
}

// Why this step comes now, when the order isn't plain: one line.
export function WhyNow({ step }: { step: AssemblyStep }) {
  const text = say(step.guide?.why, useLang());
  if (!text) return null;
  return (
    <p className="px-1 text-sm leading-snug text-fg-2">
      <span className="font-semibold text-fg">Why now:</span> <span translate="no" dir="auto">{text}</span>
    </p>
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
  step,
  refs,
  flipUrls,
  onStep,
}: {
  book: Book;
  step: AssemblyStep;
  refs: StepView["refs"]; // earlier steps it brings in whole
  flipUrls: [string | null, string | null];
  onStep: (id: string) => void;
}) {
  const lang = useLang();
  return (
    <div className="space-y-4">
      <WatchOut step={step} />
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
