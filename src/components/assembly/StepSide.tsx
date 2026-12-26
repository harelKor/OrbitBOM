"use client";

import { useMemo, useState } from "react";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useLang } from "@/components/shell/Hebrew";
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
import { StepRobotButton } from "./RobotCount";
import type { StepView } from "./stepView";

// What goes with a step's pictures, always in the same order (Harel, 2026-12-25): screws, tools,
// what to check, right and wrong, then its parts and the note.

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

function PartRows({ rows, canWork, pxPerMm }: { rows: Row[]; canWork: boolean; pxPerMm?: number | null }) {
  return (
    <ul className="space-y-1 text-[0.9375rem]">
      {rows.map((p) => (
        <li key={p.id}>
          <div className="flex items-center gap-1.5">
            {/* A tap opens the part's window, as in the 3D (Harel, 2026-12-25). */}
            <button type="button" onClick={() => void openPartWindow(p.id)} className="press -mx-1 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-raised pointer-coarse:min-h-10">
              <Thumb url={p.thumbUrl} small />
              <span className="min-w-0 flex-1">
                <span translate="no" className="block truncate">{p.name}</span>
                {/* The number goes under the name: the row also holds the In Robot button. */}
                {(p.number || p.cots) && <span className={`block truncate text-[0.6875rem] ${p.number ? "font-mono text-subtle" : "font-semibold text-amber-600"}`}>{p.number ?? "COTS"}</span>}
                {p.waits && <span className="block truncate text-xs text-amber-600">{p.waits.where}</span>}
              </span>
              {p.waits ? (
                <span className="shrink-0 text-xs font-semibold text-amber-600 tabular-nums">{`${p.waits.here} of ${p.waits.copies}`}</span>
              ) : (
                <span className="shrink-0 text-sm font-semibold text-fg-2 tabular-nums">×{p.qty}</span>
              )}
            </button>
            <StepRobotButton needs={p.needs} canWork={canWork} />
          </div>
          {pxPerMm && screwSize(p.name) && (
            <div className="my-1 w-fit rounded bg-white p-1.5">
              <RealScrew name={p.name} pxPerMm={pxPerMm} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

// Screws, drawn at their real size once this screen was measured.
export function Screws({ rows, canWork }: { rows: Row[]; canWork: boolean }) {
  const [pxPerMm, setPxPerMm] = useScreenSize();
  const [sizing, setSizing] = useState(false);
  if (!rows.length) return null;
  return (
    <section>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="label">Screws</h3>
        {rows.some((r) => screwSize(r.name)) && (
          <button type="button" className="press rounded px-1.5 text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={() => setSizing(true)}>
            {pxPerMm ? "Set real size" : "Show at real size"}
          </button>
        )}
      </div>
      <PartRows rows={rows} canWork={canWork} pxPerMm={pxPerMm} />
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
          <div className="aspect-[16/10] bg-[#f4f5f8]">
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
  canWork,
  flipUrls,
  onKit,
  onStep,
}: {
  book: Book;
  data: AssemblyData;
  ready: Readiness;
  step: AssemblyStep;
  refs: StepView["refs"]; // earlier steps it brings in whole
  done: boolean;
  canWork: boolean;
  flipUrls: [string | null, string | null];
  onKit: () => void;
  onStep: (id: string) => void;
}) {
  const lang = useLang();
  const { screws, parts } = useStepParts(book, data, ready, step, done);
  return (
    <div className="space-y-4">
      <Screws rows={screws} canWork={canWork} />
      <Tools tools={step.guide?.tools ?? []} />
      <CheckLine step={step} />
      <RightWrong step={step} urls={flipUrls} />
      {parts.length > 0 && (
        <section>
          <div className="mb-1 flex items-center justify-between gap-2">
            <h3 className="label">Parts in this step</h3>
            {ready.known && !done && (
              <button type="button" className="press rounded px-1.5 text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-9" onClick={onKit}>
                Kit list
              </button>
            )}
          </div>
          <PartRows rows={parts} canWork={canWork} />
        </section>
      )}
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
