"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "@/components/ui/CheckBadge";
import { askConfirm } from "@/components/ui/useConfirm";
import { amongCounted, elsewhere, heldGroups, type DrawerAnswer, type HeldUnits } from "@/lib/inventory/counting";

// The one question a typed count asks, only when systems have units of the item (Harel, 2026-12-31): are
// theirs among the ones counted? Two lines at most, ticked in advance: units that arrived and nobody took
// lie in the drawer, those in the robot, sent to assembly or taken with Take don't. Usually just Save.

export type CountTold = { answer: DrawerAnswer; heldIn?: string };
// An item with variants: which of its conditions the systems' units may be of, and the likely one.
export type HeldPick = { options: { id: string; label: string }[]; value: string };

export async function askHeld(counted: number, units: HeldUnits[], pick?: HeldPick): Promise<CountTold | null> {
  let told: CountTold = { answer: {}, heldIn: pick?.value };
  const yes = await askConfirm({
    title: "Which of these did you count?",
    body: <Question counted={counted} units={units} pick={pick} onChange={(t) => (told = t)} />,
    confirm: "Save",
  });
  return yes ? told : null;
}

function Question({ counted, units, pick, onChange }: { counted: number; units: HeldUnits[]; pick?: HeldPick; onChange: (told: CountTold) => void }) {
  const [answer, setAnswer] = useState<DrawerAnswer>(() => Object.fromEntries(units.map((u) => [u.key, u.here])));
  const [heldIn, setHeldIn] = useState(pick?.value);
  const [open, setOpen] = useState<boolean | null>(null); // the line whose systems are answered one by one
  useEffect(() => onChange({ answer, heldIn }));
  const set = (keys: string[], here: boolean) => setAnswer((a) => ({ ...a, ...Object.fromEntries(keys.map((k) => [k, here])) }));
  const away = elsewhere(units, answer);
  const among = amongCounted(units, answer);
  return (
    <div className="space-y-3">
      <p>Systems have these. Tick the ones that are in the drawer.</p>
      {heldGroups(units).map((g) => {
        const keys = g.systems.flatMap((s) => s.keys);
        const ticked = keys.filter((k) => answer[k]).length;
        const many = g.systems.length > 1;
        return (
          <div key={String(g.here)} className="rounded-xl border border-line bg-surface">
            <Tick state={ticked === keys.length ? true : ticked ? "mixed" : false} n={g.n} onTick={(on) => set(keys, on)}>
              <span className="block font-semibold text-fg">{g.here ? "Arrived, nobody took them" : "Taken or in the robot"}</span>
              <span translate="no" dir="auto" className="block text-xs break-words text-muted">{g.systems.map((s) => (many ? `${s.name} ${s.n}` : s.name)).join(", ")}</span>
            </Tick>
            {many && open !== g.here && (
              <button type="button" className="press min-h-9 px-3 pb-1 text-xs font-semibold text-accent hover:underline pointer-coarse:min-h-10" onClick={() => setOpen(g.here)}>
                One by one
              </button>
            )}
            {many && open === g.here && (
              <div className="max-h-60 divide-y divide-line overflow-y-auto border-t border-line pl-3">
                {g.systems.map((s) => {
                  const on = s.keys.filter((k) => answer[k]).length;
                  return (
                    <Tick key={s.name} state={on === s.keys.length ? true : on ? "mixed" : false} n={s.n} onTick={(v) => set(s.keys, v)}>
                      <span translate="no" dir="auto" className="block break-words">{s.name}</span>
                    </Tick>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {pick && pick.options.length > 1 && away > 0 && (
        <label className="flex flex-wrap items-center gap-2">
          <span>The ones not in the drawer are</span>
          <select className="input min-h-10 w-auto" value={heldIn} onChange={(e) => setHeldIn(e.target.value)}>
            {pick.options.map((o) => (
              <option key={o.id} value={o.id}>{o.label}</option>
            ))}
          </select>
        </label>
      )}
      {among > counted && <p className="text-warn">{`You counted ${counted}, so ${among - counted} of the ticked ones are missing. Untick what the systems really have.`}</p>}
      {!pick && <p aria-live="polite" className="font-semibold text-fg tabular-nums">{`${counted} in the drawer + ${away} with systems = ${counted + away}`}</p>}
    </div>
  );
}

function Tick({ state, n, onTick, children }: { state: boolean | "mixed"; n: number; onTick: (on: boolean) => void; children: React.ReactNode }) {
  return (
    <button type="button" role="checkbox" aria-checked={state} onClick={() => onTick(state !== true)} className="press flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left active:scale-[0.98]">
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 ${state ? "border-accent bg-accent text-white" : "border-line-strong"}`} aria-hidden>
        {state === true ? <CheckIcon className="h-4 w-4" /> : state && <span className="h-0.5 w-3 rounded bg-white" />}
      </span>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="font-mono font-semibold text-fg tabular-nums">{n}</span>
    </button>
  );
}
