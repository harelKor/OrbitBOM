"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Icon } from "@/components/ui/Icon";
import type { ModelKind } from "@/db/schema";
import { kg, signedKg } from "@/lib/check/commit";
import { pairKey, type Clash } from "@/lib/check/types";
import { onlyMoved, type CadChange } from "@/lib/versions/cadDiff";
import type { OnModel } from "./onModel";
import { runCommitChecks, type CommitCheckRun, type CommitModels } from "./commitChecks";

const ModelCanvas = dynamic(() => import("@/components/dashboard/ModelCanvas").then((m) => m.ModelCanvas), { ssr: false });
const noop = () => {};
const PAIR = ["#ef4444", "#38bdf8"]; // the pair's two parts, see-through so the overlap shows

// The checks run once a window, when it first opens with changes (their numbers stay while it's
// closed and opened again).
export function useCommitChecks(robotId: string, check: { kind: ModelKind; owner: string; draftId: string } | undefined, changes: CadChange[], together: boolean, on: boolean): CommitCheckRun | null {
  const [run, setRun] = useState<CommitCheckRun | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts once, the first time the window opens
    if (on && check && changes.length && !started) setStarted(true);
  }, [on, check, changes.length, started]);
  const draftId = check?.draftId;
  useEffect(() => {
    if (!started || !check) return;
    return runCommitChecks(robotId, check, changes.filter((c) => c.change !== "removed" && !(together && onlyMoved(c))).map((c) => c.key), together, setRun);
    // One run per check (the window is made again for a new one).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, robotId, draftId]);
  return run;
}

// What the commit brings in, as warnings that never hold Commit back (Harel, 2026-12-31): overlaps
// that weren't there before, each tap showing the two parts in 3D, and the weight change.
// `onModel`: beside Onshape's model they are shown there, and the parts that weigh most in the change are named.
export function CommitWarnings({ run, onModel }: { run: CommitCheckRun | null; onModel?: OnModel }) {
  const [shown, setShown] = useState<string | null>(null);
  if (!run) return null;
  if (run.state === "working") return <p className="text-xs text-subtle tabular-nums">
        Checking interference and weight: <span>{run.step}</span>
      </p>;
  if (run.state === "error") return <p className="text-xs text-subtle">
        The interference and weight check couldn&apos;t run: <span>{run.error}</span>
      </p>;
  const { clashes, weight } = run;
  const heavier = weight.deltaG > 0;
  return (
    <div className="space-y-2">
      {clashes.length > 0 && (
        <div className="panel overflow-hidden border-amber-500/50">
          <p className="flex items-center gap-2 bg-amber-500/15 px-3 py-2 text-sm font-semibold text-warn">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            {clashes.length === 1 ? "1 new interference" : `${clashes.length} new interferences`}
          </p>
          <ul className="divide-y divide-line">
            {clashes.map((c) => {
              const k = pairKey(c.a, c.b);
              const open = shown === k;
              return (
                <li key={k}>
                  <button type="button" onClick={() => {
                      setShown(open ? null : k);
                      if (!open) onModel?.clash(c);
                    }} aria-expanded={open} className="press flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-raised pointer-coarse:min-h-11">
                    <span className="min-w-0 flex-1">
                      <span translate="no" className="font-semibold">{c.aName}</span>
                      <span className="text-subtle"> ↔ </span>
                      <span translate="no" className="font-semibold">{c.bName}</span>
                    </span>
                    {c.depthMm > 0 && <span className="shrink-0 text-xs text-subtle tabular-nums">{`${c.depthMm} mm deep`}</span>}
                    {c.copies > 1 && <span className="shrink-0 text-xs text-subtle tabular-nums">×{c.copies}</span>}
                    <Icon name="chevron" className={`h-4 w-4 shrink-0 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />
                  </button>
                  {open && !onModel && <PairView models={run.models} clash={c} />}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <p className="text-sm">
        <span className="font-semibold">Weight </span>
        <span className={`font-semibold tabular-nums ${heavier ? "text-warn" : ""}`}>{signedKg(weight.deltaG)}</span>
        <span className="text-subtle tabular-nums"> {`(${kg(weight.beforeG)} → ${kg(weight.afterG)})`}</span>
      </p>
      {onModel && (weight.parts ?? []).length > 0 && (
        <ul className="text-xs">
          {weight.parts!.map((p) => (
            <li key={p.key}>
              <button type="button" onClick={() => onModel.part(p.key)} className="flex min-h-7 w-full items-center gap-2 rounded px-1 text-left hover:bg-raised">
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className={`shrink-0 tabular-nums ${p.g > 0 ? "text-warn" : ""}`}>{signedKg(p.g)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {weight.guessed > 0 && <p className="text-xs text-subtle">New parts with no material yet are counted as aluminium.</p>}
    </div>
  );
}

// The two parts, every copy where the new model has it.
function PairView({ models, clash }: { models: CommitModels; clash: Clash }) {
  const model = useMemo<ViewerModel>(() => ({ studios: models.studios, keys: models.keys, placements: models.now.filter((p) => p.k === clash.a || p.k === clash.b) }), [models, clash]);
  const colors = useMemo(() => new Map([[clash.a, PAIR[0]], [clash.b, PAIR[1]]]), [clash]);
  const names = useMemo(() => new Map([[clash.a, clash.aName], [clash.b, clash.bName]]), [clash]);
  return (
    <div className="relative mx-3 mb-3 h-56 overflow-hidden stage-frame">
      <ModelCanvas model={model} colors={colors} mode="status" statusOpacity={0.6} locateKey={null} onLocated={noop} names={names} cube={false} />
    </div>
  );
}
