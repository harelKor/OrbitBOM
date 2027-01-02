"use client";

import { useRouter } from "next/navigation";
import { lazy, Suspense, useState, useTransition } from "react";
import { startFabBatch, takeFabParts } from "@/app/(app)/groups/actions";
import { wouldGoToQa } from "@/components/bom/MoveToQa";
import type { SaveFn } from "@/components/bom/fields";
import type { CardPart } from "@/components/bom/types";
import { BrokeFromStatus } from "@/components/issues/PartIssues";
import { useIsPlaying } from "@/components/issues/PlayingRobots";
import { useMode } from "@/components/shell/ModeContext";
import { can, pickableStatuses } from "@/components/shell/mode";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { countAt, fabCounts, FINISHED_STATUS, IN_PROCESS_STATUS } from "@/lib/fab";
import type { PartChanges } from "@/lib/parts/changes";
import { keptInLabel } from "@/lib/parts/keptIn";
import { safeAction } from "@/lib/safeAction";
import { qaNext, statusQuantity } from "@/lib/status";
import type { FabNow } from "@/lib/stickers/fabNow";
import type { Verdict } from "@/lib/stickers/state";
import { nextSteps, type NextStep } from "@/lib/stickers/nextStep";

// The two ways Shop Fab Work's Move stage offers (a made part held at its machine).
const TO_QA: PartChanges = { qaHeld: false };
const TO_POST: PartChanges = { status: "Post Processing", atProcess: true };

const QaChecklist = lazy(() => import("@/components/qa/QaChecklist").then((m) => ({ default: m.QaChecklist })));

// The sticker page's next step for the part in the member's hand (rules in lib/stickers/nextStep.ts): the
// likely one big, a second smaller beside it. Big enough for gloves. Each goes through the same change the
// part's card makes, so the server's status rules apply as there.
export function NextSteps({ part, robotId, tone, me, fab, save }: { part: CardPart; robotId: string | null; tone: Verdict["tone"]; me: string; fab: FabNow | null; save: SaveFn }) {
  const router = useRouter();
  const { mode } = useMode();
  const playing = useIsPlaying(robotId);
  const [qa, setQa] = useState(false);
  const [broke, setBroke] = useState(false);
  const [busy, startTransition] = useTransition();
  const statuses = pickableStatuses(mode);
  // Shop Fab's Work buttons are for whoever may set In Process (the Build Team, an admin in Edit).
  const make = mode !== "none" && (!statuses || statuses.includes(IN_PROCESS_STATUS));
  const steps = nextSteps(part, tone, { work: can(mode, "work"), make, review: can(mode, "review"), playing }, fab?.batch ?? null);
  if (!steps.length && !qa && !broke) return null;

  // A count that finishes the last step before QA is saved held, as the card's "+" does; the big
  // button then turns into Move to QA.
  const count = (changes: PartChanges) => save(wouldGoToQa(part, changes) ? { ...changes, qaHeld: true } : changes);
  // Shop Fab's "I'm on it": the part's own batch when it's in one, else a batch of the member's.
  const take = async () => {
    if (!robotId) return;
    const batch = fab?.batch ?? null;
    if (batch?.madeBy && batch.madeBy !== me && !(await askConfirm({ title: `Take ${batch.madeBy}'s batch?`, body: "It becomes yours.", confirm: "I'm on it" }))) return;
    startTransition(async () => {
      const r = await safeAction(() => (batch ? startFabBatch(batch.id, batch.madeBy) : takeFabParts(robotId, [part.id], fab?.from ?? null)));
      if (r.error) toast(r.error, true);
    });
  };
  const run = (s: NextStep) => {
    if (s.kind === "take") return void take();
    if (s.kind === "qa") return setQa(true);
    if (s.kind === "broke") return setBroke(true);
    if (s.kind === "toQa") return save(TO_QA);
    if (s.kind === "toPost") return save(TO_POST);
    if (s.kind === "putAway") return save({ keptIn: s.place });
    // Shop Fab's check on a part in Post Processing: all of it post-processed, on to Ready QA.
    if (s.kind === "postDone") return save({ status: FINISHED_STATUS, add: { postDone: Math.min(statusQuantity(part), 1000) } });
    const c = fabCounts(part);
    if (!c.current) return;
    if (s.kind === "addOne" && c.addOne) count(c.addOne);
    if (s.kind === "allMade") count(countAt(c.current.n, s.left));
  };

  return (
    <>
      {steps.length > 0 && (
        <div className={`grid gap-2 ${steps.length > 1 ? "grid-cols-[2fr_1fr]" : ""}`}>
          {steps.map((s, i) => (
            <button
              key={s.kind}
              type="button"
              onClick={() => run(s)}
              disabled={s.kind === "take" && (busy || s.bare)}
              className={`${s.kind === "broke" ? "press rounded-lg bg-rose-600 text-white hover:bg-rose-500" : s.kind === "putAway" ? "press rounded-lg bg-amber-400 text-black hover:bg-amber-300" : i === 0 ? "btn-primary" : "btn"} flex min-w-0 items-center justify-center gap-2 px-3 font-extrabold active:scale-[0.98] ${i === 0 ? "min-h-16 text-lg" : "min-h-16 text-base"}`}
            >
              {s.kind === "take" ? <TakeLabel busy={busy} bare={s.bare} parts={fab?.batch?.waiting ?? 1} /> : <StepLabel step={s} system={part.systemName} />}
            </button>
          ))}
        </div>
      )}
      {qa && (
        <Suspense>
          <QaChecklist
            part={part}
            checkTo={qaNext(part)}
            onClose={() => setQa(false)}
            onDone={() => {
              setQa(false);
              router.refresh();
            }}
          />
        </Suspense>
      )}
      {broke && (
        <BrokeFromStatus
          partId={part.id}
          onClose={() => {
            setBroke(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

// In a batch every waiting part of it starts, so the button says how many.
function TakeLabel({ busy, bare, parts }: { busy: boolean; bare: boolean; parts: number }) {
  return (
    <span className="flex min-w-0 flex-col items-center leading-tight">
      <span>{busy ? "Starting…" : bare ? "No material yet" : "I'm on it"}</span>
      {parts > 1 && !busy && <span className="text-xs font-semibold">{`Its whole batch, ${parts} parts`}</span>}
    </span>
  );
}

function StepLabel({ step, system }: { step: Exclude<NextStep, { kind: "take" }>; system: string }) {
  switch (step.kind) {
    case "qa":
      return <span>Start QA</span>;
    case "toQa":
      return <span>Move to QA</span>;
    case "toPost":
      return <span>P-P first</span>;
    case "postDone":
      return <span>Post-processing done</span>;
    case "addOne":
      return <span className="tabular-nums">+1 made</span>;
    case "allMade":
      return <span>All made</span>;
    case "broke":
      return (
        <>
          <Icon name="alert" className="h-5 w-5 shrink-0" />
          <span>This broke</span>
        </>
      );
    case "putAway":
      // Two lines: "Put it in" and the place (a pattern of its own, the system's name kept).
      return (
        <span className="flex min-w-0 flex-col items-center leading-tight">
          <span className="text-xs font-semibold">Put it in</span>
          <span className="max-w-full truncate">{keptInLabel(step.place, system)}</span>
        </span>
      );
  }
}
