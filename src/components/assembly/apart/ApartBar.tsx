"use client";

import { useState } from "react";
import { useLang } from "@/components/shell/Hebrew";
import { Icon } from "@/components/ui/Icon";
import { shortName, titleOf } from "@/lib/assembly/apart";
import type { Apart } from "./useApart";

// Under the 3D: Undo, what the last tap asks (or what to do next), and New step.
export function ApartBar({ apart, nameOf, ready, several, onSeveral, canGroup }: { apart: Apart; nameOf: (c: string) => string; ready: boolean; several: boolean; onSeveral: (on: boolean) => void; canGroup: boolean }) {
  const { ask, pick, offer, own, left } = apart;
  const lang = useLang();
  const say = (copies: readonly string[]) => titleOf(copies, nameOf, lang);
  const screws = ask?.plan ? ask.plan.screws : (ask?.held.length ?? 0);
  const by = ask?.plan?.by ?? [];
  // Asked before its way out is known: the screws at least are.
  const waiting = !!ask && !ask.plan;
  return (
    <>
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex flex-col items-center gap-2">
        <div className="pointer-events-auto max-w-full animate-pop rounded-xl border border-line bg-surface/95 px-3 py-2 text-sm shadow-lg backdrop-blur" role="status">
          {ask?.sub && ask.plan ? (
            <SubName n={ask.parts.length} screws={screws} by={by.map((c) => shortName(nameOf(c), lang))} onYes={(name) => apart.yes(name)} onNo={apart.drop} />
          ) : ask ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <div className="min-w-0">
                <p translate="no" className="max-w-[26rem] truncate font-semibold">{say(ask.parts)}</p>
                {screws > 0 && <p className="text-fg-2">{screws === 1 ? "1 screw holds it" : `${screws} screws hold it`}</p>}
                {by.length > 0 && (
                  <p className="text-amber-600">
                    <span translate="no">{say(by)}</span> <span>{by.length === 1 ? "is in the way" : "are in the way"}</span>
                  </p>
                )}
                {waiting && !screws && <p className="text-muted">{ready ? "Finding the way out…" : "Reading the parts…"}</p>}
              </div>
              {(ask.plan || screws > 0) && (
                <button className="btn-primary h-10 px-4" disabled={ask.go} onClick={() => apart.yes()}>
                  {ask.go ? "Finding the way out…" : by.length ? "Take it anyway" : "Take them too"}
                </button>
              )}
              <button className="btn h-10 px-3" onClick={apart.drop}>
                Cancel
              </button>
            </div>
          ) : pick.length ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold tabular-nums">{pick.length === 1 ? "1 part picked" : `${pick.length} parts picked`}</span>
              <button className="btn-primary h-10 px-4" onClick={() => void apart.begin(pick)}>
                {pick.length === 1 ? "Take it off" : "Take them off"}
              </button>
              {canGroup && pick.length > 1 && (
                <button className="btn h-10 px-3" onClick={() => void apart.begin(pick, true)}>
                  Make a sub-assembly
                </button>
              )}
              <button className="btn h-10 px-3" onClick={apart.drop}>
                Clear
              </button>
            </div>
          ) : offer ? (
            <div className="flex flex-wrap items-center gap-3">
              <span>{offer.kind === "loose" ? (offer.n === 1 ? "1 part holds on to nothing now" : `${offer.n} parts hold on to nothing now`) : offer.n === 1 ? "1 more like it can come off" : `${offer.n} more like it can come off`}</span>
              <button className="btn-primary h-10 px-4" onClick={apart.takeOffer}>
                {offer.n === 1 ? "Take it too" : "Take them too"}
              </button>
            </div>
          ) : (
            <span className="text-muted">{!left.size ? "Everything is off. Save the steps." : several ? "Tap the parts that go together" : own.groups.length ? "Tap the next part to take off" : "Tap a part to take it off"}</span>
          )}
        </div>
        <div className="pointer-events-auto flex gap-2">
          <button className="btn h-11 bg-surface px-4 shadow" disabled={!apart.canUndo} onClick={apart.undo}>
            <Icon name="undo" className="h-4 w-4" /> Undo
          </button>
          <button className={`h-11 px-4 shadow ${several ? "btn-primary" : "btn bg-surface"}`} aria-pressed={several} onClick={() => onSeveral(!several)}>
            Pick several
          </button>
          <button className="btn h-11 bg-surface px-4 shadow" disabled={!own.groups.length || own.fresh} onClick={apart.close}>
            New step
          </button>
        </div>
      </div>
      {apart.failed && (
        <p className="absolute inset-x-0 top-2 z-20 mx-auto w-fit rounded-md bg-rose-500/15 px-3 py-1.5 text-sm text-rose-600">The parts couldn&apos;t be read. Close the window and open it again.</p>
      )}
    </>
  );
}

function SubName({ n, screws, by, onYes, onNo }: { n: number; screws: number; by: string[]; onYes: (name: string) => void; onNo: () => void }) {
  const [name, setName] = useState("");
  return (
    <form
      className="flex flex-wrap items-center gap-x-3 gap-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onYes(name.trim());
      }}
    >
      <div>
        <p className="font-semibold">{`Sub-assembly of ${n} parts`}</p>
        {screws > 0 && <p className="text-fg-2">{screws === 1 ? "1 screw holds it" : `${screws} screws hold it`}</p>}
        {by.length > 0 && (
          <p className="text-amber-600">
            <span translate="no">{by.join(", ")}</span> <span>{by.length === 1 ? "is in the way" : "are in the way"}</span>
          </p>
        )}
      </div>
      <input translate="no" className="input h-10 w-44" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Gearbox" aria-label="Sub-assembly name" autoFocus />
      <button type="submit" className="btn-primary h-10 px-4" disabled={!name.trim()}>
        Take it off whole
      </button>
      <button type="button" className="btn h-10 px-3" onClick={onNo}>
        Cancel
      </button>
    </form>
  );
}
