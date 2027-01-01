"use client";

import { useState } from "react";
import { Dialog } from "@/components/Dialog";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import type { FreeJob } from "@/lib/assembly/free";
import { say, shotsOf } from "@/lib/assembly/guide";
import type { Place } from "@/lib/assembly/groups";
import { stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { Tools } from "./StepSide";

// "I'm free" (plan/assembly-build-map.md, Harel 2027-01-01): one job to take, its parts here and nobody on
// it, the one most steps wait for first. Which ones: lib/assembly/free.ts.
export function FreeButton({ book, place, jobs, onTake }: { book: Book; place: Place; jobs: FreeJob[]; onTake: (p: Place, s: AssemblyStep) => void }) {
  const lang = useLang();
  const [at, setAt] = useState<number | null>(null);
  if (!jobs.length) return null;
  const job = at === null ? null : jobs[at % jobs.length];
  const { step, place: where } = job?.row ?? jobs[0].row;
  const first = stepTitle(book, step, lang);
  const sub = where.sub && where.systemId ? book.subName(where.systemId, where.sub) : null;
  const name = sub ?? (step.job ? say(step.job, lang) : first);
  const system = where.systemId && !place.systemId ? book.systemName(where.systemId) : null;
  const url = shotsOf(step)[0]?.imageUrl ?? step.imageUrl;
  const tools = [...new Set((job?.steps ?? []).flatMap((s) => s.guide?.tools ?? []))];
  const n = job?.steps.length ?? 0;
  return (
    <>
      <button type="button" className="btn-primary h-10 px-4 active:scale-[0.98]" onClick={() => setAt(0)}>
        <Icon name="wrench" className="h-4 w-4" /> I&apos;m free
      </button>
      <Dialog open={!!job} onClose={() => setAt(null)} title="Your next job" sheet compact>
        {job && (
          <div className="space-y-4">
            {url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={url} src={url} alt="" className="aspect-[4/3] max-h-[40dvh] w-full animate-pop rounded-lg border border-line bg-raised object-cover" />
            )}
            <div>
              {system && <p translate="no" dir="auto" className="text-sm text-muted">{system}</p>}
              <h3 translate="no" dir="auto" className="display text-2xl">{name}</h3>
              {name !== first && (
                <p className="text-sm text-fg-2">
                  <span>Starts with</span> <span translate="no" dir="auto" className="font-semibold">{first}</span>
                </p>
              )}
              <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="text-muted">{n === 1 ? "1 step" : `${n} steps`}</span>
                <span className="font-semibold text-ok">{job.row.next + 1 >= n ? "Parts are here" : job.row.next ? `${job.row.next + 1} steps can be built now` : "1 step can be built now"}</span>
                {job.opens > 0 && <span className="font-semibold text-fg-2">{job.opens === 1 ? "1 step waits for it" : `${job.opens} steps wait for it`}</span>}
              </p>
            </div>
            <Tools tools={tools} />
            <div className="flex gap-2">
              {jobs.length > 1 && (
                <button type="button" className="btn h-12 px-5" onClick={() => setAt((at ?? 0) + 1)}>
                  Another
                </button>
              )}
              <button
                type="button"
                className="btn-primary h-12 flex-1 justify-center active:scale-[0.98]"
                onClick={() => {
                  setAt(null);
                  onTake(where, step);
                }}
              >
                Take it
              </button>
            </div>
          </div>
        )}
      </Dialog>
    </>
  );
}
