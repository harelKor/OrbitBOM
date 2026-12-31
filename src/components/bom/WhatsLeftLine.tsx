"use client";

import Link from "next/link";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { leftCounts, nextStep, STEPS, type Step, type WhatsLeft } from "./whatsLeft";
import type { CardPart } from "./types";

export const STEP_LABEL: Record<Step, string> = { setup: "Set up", name: "Name", draw: "Draw", release: "Release" };
const TITLE: Record<Step, string> = {
  setup: "Parts with no type, machine, material or shelf item yet, or a suggestion to answer",
  name: "Made parts with no code yet, or numbered out of order",
  draw: "Parts with no drawing, one older than the part, or one nobody checked",
  release: "Parts that only wait to be released",
};

// The system page's "What's left" (Harel, 2026-12-31), for whoever sets its BOM up: the four jobs in
// the order they're done, each with how many parts wait for it. The first with work is the filled button.
// A press opens that job's tool with exactly those parts. Nothing left: no line. `steps`: the ones this
// page has (a Project's parts have no codes). `update`: what the last Update BOM left of it.
export function WhatsLeftLine({
  left,
  steps = STEPS,
  on,
  onStep,
  update,
}: {
  left: WhatsLeft<CardPart>;
  steps?: readonly Step[];
  on: Step | null; // the tool open now
  onStep: (step: Step) => void;
  update?: React.ReactNode;
}) {
  const counts = leftCounts(left);
  const next = nextStep(counts);
  if (!next && !on && !update) return null;
  return (
    <section aria-label="What's left" className="space-y-1.5">
      {(next || on) && (
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold text-muted max-sm:w-full">What&apos;s left</span>
        {steps.map((s) => {
          const n = counts[s];
          if (!n && on !== s)
            return (
              <span key={s} className="inline-flex items-center gap-1 px-1.5 text-sm text-subtle">
                <CheckIcon className="h-3.5 w-3.5 text-ok" />
                {STEP_LABEL[s]}
              </span>
            );
          const main = on ? on === s : next === s;
          return (
            <button key={s} type="button" aria-pressed={on === s} onClick={() => onStep(s)} title={TITLE[s]} className={`${main ? "btn-primary" : "btn"} gap-1.5 active:scale-[0.98]`}>
              {STEP_LABEL[s]}
              <span className={`rounded-full px-1.5 text-xs font-bold tabular-nums ${main ? "bg-white/25" : "bg-raised"}`}>{n}</span>
            </button>
          );
        })}
      </div>
      )}
      {update}
    </section>
  );
}

// "This update left: 4 to set up · 2 drawings to update": of the parts the newest BOM version added or
// changed, what still waits. A press opens the job with only those. Gone once they're done.
// `onOrder`: bought parts it took out of CAD whose order still comes, to receive or cancel in Orders.
export function UpdateLeft({ label, setup, draw, onOrder, onStep }: { label: string; setup: number; draw: number; onOrder: number; onStep: (step: Step) => void }) {
  const link = "press rounded font-medium text-fg-2 underline decoration-line-strong underline-offset-2 hover:text-accent active:scale-[0.98] pointer-coarse:min-h-9";
  return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted">
      <span translate="no" className="font-mono text-xs font-semibold text-fg-2">{label}</span>
      <span>left:</span>
      {setup > 0 && (
        <button type="button" className={link} onClick={() => onStep("setup")}>
          {`${setup} to set up`}
        </button>
      )}
      {setup > 0 && draw > 0 && <span aria-hidden className="text-subtle">·</span>}
      {draw > 0 && (
        <button type="button" className={link} onClick={() => onStep("draw")}>
          {`${draw} to draw`}
        </button>
      )}
      {onOrder > 0 && (
        <>
          {(setup > 0 || draw > 0) && <span aria-hidden className="text-subtle">·</span>}
          <Link href="/cots/order-list" className={`${link} pointer-coarse:inline-flex pointer-coarse:items-center`} title="Removed from CAD but still on order: receive them to the shelf or cancel the order">
            {onOrder === 1 ? "1 removed part still on order" : `${onOrder} removed parts still on order`}
          </Link>
        </>
      )}
    </p>
  );
}
