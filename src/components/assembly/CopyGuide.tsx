"use client";

import { useState } from "react";
import { copyAssemblyGuide } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import type { GuideOffer } from "@/lib/assembly/copyGuideSave";
import type { Place } from "@/lib/assembly/groups";
import { stepTitle, type Book } from "@/lib/assembly/view";
import type { AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";

// The guide of a season's other robot, copied to the one that has none (Harel, 2026-12-29). The rules are in
// lib/assembly/copyGuide.ts; what comes over is drafts, approved with the bar above the steps.

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function CopyGuideOffer({ robotId, systemId, offer }: { robotId: string; systemId: string | null; offer: GuideOffer }) {
  const [busy, setBusy] = useState(false);
  const copy = async () => {
    setBusy(true);
    const r = await safeAction(() => copyAssemblyGuide(robotId, systemId));
    setBusy(false);
    if (r.error) return toast(r.error, true);
    const said = [`${count(r.steps ?? 0, "step")} copied`, r.look ? `${r.look} to look at: their parts changed` : "", r.qa ? `QA lines for ${count(r.qa, "part")}` : ""];
    toast(said.filter(Boolean).join(" · "));
  };
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-line p-6 text-center">
      <p className="text-sm text-muted">No steps yet.</p>
      <button type="button" className="btn-primary min-h-11 px-4 py-2 active:scale-[0.98]" disabled={busy} onClick={copy}>
        <Icon name="layers" className="h-4 w-4 shrink-0" />
        <span>{busy ? "Copying…" : `Copy ${offer.robot}'s guide`}</span>
      </button>
      <p className="text-sm text-fg-2">
        <span>{count(offer.steps, "step")}</span>
        {offer.subs > 0 && (
          <>
            {", "}
            <span>{offer.subs === 1 ? "1 sub-assembly" : `${offer.subs} sub-assemblies`}</span>
          </>
        )}
      </p>
    </div>
  );
}

// The copied drafts whose parts aren't the same here: a tap goes to each.
export function CopiedToLook({ book, steps, onGo }: { book: Book; steps: AssemblyStep[]; onGo: (p: Place, stepId: string) => void }) {
  const lang = useLang();
  const look = steps.filter((s) => s.draft && s.guide?.copied);
  if (!look.length) return null;
  return (
    <div className="flex w-full flex-wrap items-center gap-1.5">
      <span className="text-fg-2">{`${look.length} to look at: their parts changed`}</span>
      {look.map((s) => {
        const place = { systemId: s.systemId, sub: s.subCode };
        return (
          <button key={s.id} type="button" onClick={() => onGo(place, s.id)} className="press max-w-56 truncate rounded-md border border-amber-500/60 px-2 py-0.5 font-semibold text-amber-600 hover:bg-amber-500/10 active:scale-[0.98] pointer-coarse:min-h-9">
            <span className="tabular-nums">{book.steps(place).indexOf(s) + 1}.</span> <span translate="no" dir="auto">{stepTitle(book, s, lang)}</span>
          </button>
        );
      })}
    </div>
  );
}

// Over such a draft's pictures: which parts.
export function CopiedNote({ step }: { step: AssemblyStep }) {
  const c = step.draft ? step.guide?.copied : undefined;
  if (!c) return null;
  return (
    <p className="flex flex-wrap gap-x-2 border-t border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-600">
      <span>{`Not the same as on ${c.robot}`}</span>
      <span translate="no" className="text-fg">{c.parts.join(", ")}</span>
    </p>
  );
}
