"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import type { ViewerModel } from "@/components/dashboard/ModelCanvas";
import { Icon } from "@/components/ui/Icon";
import type { ModelKind } from "@/db/schema";
import { kg, signedWeight } from "@/lib/check/commit";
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

const FIRST = 4; // the deepest ones; the rest behind a press

// What the commit brings in, as warnings that never hold Commit back (Harel, 2026-12-31): overlaps
// that weren't there before, each tap showing the two parts in 3D, and the weight change.
// `onModel`: beside Onshape's model they are shown there.
export function CommitWarnings({ run, onModel }: { run: CommitCheckRun | null; onModel?: OnModel }) {
  const [own, setOwn] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  if (!run) return null;
  if (run.state === "working") return <p className="text-xs text-subtle tabular-nums">
        Checking interference and weight: <span>{run.step}</span>
      </p>;
  if (run.state === "error") return <p className="text-xs text-subtle">
        The interference and weight check couldn&apos;t run: <span>{run.error}</span>
      </p>;
  const { weight } = run;
  const clashes = [...run.clashes].sort((a, b) => b.depthMm - a.depthMm);
  const shown = onModel ? onModel.pair : own;
  const list = all ? clashes : clashes.slice(0, FIRST);
  const changed = Math.round(Math.abs(weight.deltaG)) >= 1;
  return (
    <div className="space-y-3">
      {clashes.length > 0 ? (
        <section className="space-y-1.5">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-warn">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            {clashes.length === 1 ? "1 new interference" : `${clashes.length} new interferences`}
          </h3>
          <ul className="panel divide-y divide-line overflow-hidden">
            {list.map((c) => {
              const k = pairKey(c.a, c.b);
              const open = shown === k;
              return (
                <li key={k}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!onModel) setOwn(open ? null : k);
                      else if (open) onModel.onOpen(null);
                      else onModel.clash(c);
                    }}
                    aria-pressed={onModel ? open : undefined}
                    aria-expanded={onModel ? undefined : open}
                    className={`press flex w-full items-center gap-3 px-3 py-2 text-left text-sm pointer-coarse:min-h-11 ${open && onModel ? "bg-accent/15" : "hover:bg-raised"}`}
                  >
                    <span className="min-w-0 flex-1">
                      <span translate="no" dir="auto" title={c.aName} className="block truncate font-semibold">{c.aName}</span>
                      <span className="flex gap-1 text-xs text-muted">
                        <span className="shrink-0">into</span>
                        <span translate="no" dir="auto" title={c.bName} className="truncate">{c.bName}</span>
                      </span>
                    </span>
                    {c.copies > 1 && <span className="shrink-0 text-xs text-subtle tabular-nums">×{c.copies}</span>}
                    {c.depthMm > 0 && <span className="shrink-0 text-sm text-fg-2 tabular-nums">{`${c.depthMm} mm`}</span>}
                    {!onModel && <Icon name="chevron" className={`h-4 w-4 shrink-0 text-subtle transition-transform ${open ? "rotate-90" : ""}`} />}
                  </button>
                  {open && !onModel && <PairView models={run.models} clash={c} />}
                </li>
              );
            })}
            {clashes.length > list.length && (
              <li>
                <button type="button" onClick={() => setAll(true)} className="press w-full px-3 py-2 text-left text-xs font-semibold text-accent hover:bg-raised pointer-coarse:min-h-11">
                  {`Show ${clashes.length - list.length} more`}
                </button>
              </li>
            )}
          </ul>
        </section>
      ) : (
        <p className="text-sm text-ok">No new interferences</p>
      )}
      <p className="flex items-baseline gap-2 text-sm">
        <span className="flex-1 font-semibold">Weight</span>
        {changed && <span className={`font-semibold tabular-nums ${weight.deltaG > 0 ? "text-warn" : "text-ok"}`}>{signedWeight(weight.deltaG)}</span>}
        <span className="text-fg-2 tabular-nums">{kg(weight.afterG)}</span>
      </p>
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
