"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { takeFromShelf, type TakeOptions } from "@/app/(app)/inventory/take-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { StepButton } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/Toaster";
import type { TakeTo } from "@/lib/inventory/take";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { read } from "@/lib/reads";
import { safeAction } from "@/lib/safeAction";
import { localDay } from "./lending/dates";
import type { Item } from "./types";

// Take (Harel, 2026-12-27): "a number box to input how much was taken" and a dropdown of who for:
// the picked robot's systems, the teams that have parts of ours, or anything else (Lent items).

type Takeable = Pick<Item, "id" | "name" | "inStock" | "sheet" | "station" | "usage">;
// Raw stock is cut in Shop Fab, and a PC station's stock is its PCs.
export const canTake = (item: Pick<Takeable, "sheet" | "station">) => !item.sheet && !item.station;

const LAST = "orbit:take-to"; // the last place taken for, on this device: the next part is usually for it too
const lastPlace = () => {
  try {
    return localStorage.getItem(LAST) ?? "";
  } catch {
    return "";
  }
};
const NEW = { prototype: "new:prototype", team: "new:team", use: "new:use" } as const;
const ASK: Record<string, { label: string; placeholder: string }> = {
  [NEW.prototype]: { label: "Prototype's name", placeholder: "e.g. Roller intake" },
  [NEW.team]: { label: "Team number or name", placeholder: "e.g. 5654 or Almost Famous" },
  [NEW.use]: { label: "What is it for?", placeholder: "e.g. School open day" },
};

export function TakeButton({ item, className = "btn-primary min-h-11 active:scale-[0.98]", onTaken }: { item: Takeable; className?: string; onTaken?: (count: number) => void }) {
  const work = useCan("work");
  const [open, setOpen] = useState(false);
  if (!work || !canTake(item)) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        disabled={item.inStock < 1}
        title={item.inStock < 1 ? "None in stock" : "Take some off the shelf"}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        Take
      </button>
      {open && <TakeWindow item={item} onClose={() => setOpen(false)} onTaken={onTaken} />}
    </>
  );
}

function TakeWindow({ item, onClose, onTaken }: { item: Takeable; onClose: () => void; onTaken?: (count: number) => void }) {
  const ids = useId();
  const [options, setOptions] = useState<TakeOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState("1");
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, start] = useTransition();
  useEffect(() => {
    let live = true;
    read("takeOptions").then(
      (o) => live && setOptions(o),
      () => live && setError("Couldn't load the list. Check the connection and try again."),
    );
    return () => {
      live = false;
    };
  }, []);

  const robot = options?.robot ?? null;
  const systems = robot?.systems.map((s) => ({ value: `system:${s.id}`, label: s.name })) ?? [];
  const lends = (use: boolean) => (options?.lends ?? []).filter((l) => l.use === use).map((l) => ({ value: `lend:${l.id}`, label: l.name }));
  const [teams, uses] = [lends(false), lends(true)];
  const known = new Set([...systems, ...teams, ...uses].map((o) => o.value));
  const last = options ? lastPlace() : "";
  const place = picked ?? (known.has(last) ? last : "");
  const ask = ASK[place];

  const max = Math.floor(item.inStock);
  const left = leftOnShelf(item);
  const n = /^\d+$/.test(count.trim()) ? Number(count) : 0;
  const step = (d: number) => setCount(String(Math.max(1, Math.min(max, n + d))));
  const ready = !!options && n >= 1 && n <= max && !!place && (!ask || !!name.trim());

  const take = () => {
    if (!ready || busy) return;
    const [kind, id] = place.split(":");
    const to: TakeTo =
      place === NEW.prototype
        ? { kind: "prototype", robotId: robot!.id, name: name.trim() }
        : place === NEW.team || place === NEW.use
          ? { kind: id as "team" | "use", name: name.trim() }
          : { kind: kind as "system" | "lend", id };
    start(async () => {
      setError(null);
      const r = await safeAction(() => takeFromShelf({ itemId: item.id, count: n, day: localDay(), to }));
      if (r.error) return setError(r.error);
      try {
        localStorage.setItem(LAST, place);
      } catch {}
      if ("message" in r && r.message) toast(r.message);
      onTaken?.(n);
      onClose();
    });
  };

  return (
    // Opened from inside other windows: a tap or Enter in here is never theirs.
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Dialog open onClose={onClose} title="Take" sheet>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            take();
          }}
        >
          <p dir="auto" translate="no" className="text-lg leading-snug font-semibold break-words text-fg">{item.name}</p>
          <div>
            <label className="label" htmlFor={`${ids}n`}>How many</label>
            <div className="flex items-center gap-3">
              <StepButton step={-1} size="xl" onClick={() => step(-1)} disabled={n <= 1} />
              <input
                id={`${ids}n`}
                value={count}
                onChange={(e) => setCount(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                inputMode="numeric"
                autoComplete="off"
                className="input h-12 w-24 text-center font-mono text-2xl font-semibold tabular-nums"
              />
              <StepButton step={1} size="xl" onClick={() => step(1)} disabled={n >= max} />
              <span className="text-sm text-muted tabular-nums">{`of ${max} in stock`}</span>
            </div>
            {n > max ? (
              <p className="mt-1.5 text-sm text-rose-600 dark:text-rose-400">{`The count says only ${max} are left.`}</p>
            ) : (
              left < max && <p className={`mt-1.5 text-sm tabular-nums ${n > left ? "text-amber-700 dark:text-amber-300" : "text-muted"}`}>{`${max - left} of them already went to systems`}</p>
            )}
          </div>
          <div>
            <label className="label" htmlFor={`${ids}to`}>What for</label>
            <select id={`${ids}to`} className="input min-h-12" value={place} disabled={!options} onChange={(e) => setPicked(e.target.value)}>
              <option value="" disabled>{options ? "Choose" : "Loading…"}</option>
              {robot && (systems.length > 0 || robot.prototypes) && (
                <optgroup label={robot.name} translate="no">
                  {systems.map((o) => <option key={o.value} value={o.value} translate="no">{o.label}</option>)}
                  {robot.prototypes && <option value={NEW.prototype} translate="yes">+ New prototype</option>}
                </optgroup>
              )}
              <optgroup label="Teams">
                {teams.map((o) => <option key={o.value} value={o.value} translate="no">{o.label}</option>)}
                <option value={NEW.team}>+ New team</option>
              </optgroup>
              <optgroup label="Something else">
                {uses.map((o) => <option key={o.value} value={o.value} translate="no">{o.label}</option>)}
                <option value={NEW.use}>+ Else</option>
              </optgroup>
            </select>
          </div>
          {ask && (
            <div key={place}>
              <label className="label" htmlFor={`${ids}name`}>{ask.label}</label>
              <input id={`${ids}name`} dir="auto" className="input min-h-12" value={name} onChange={(e) => setName(e.target.value)} placeholder={ask.placeholder} maxLength={120} autoComplete="off" autoFocus />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          <button type="submit" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={!ready || busy}>
            {busy ? "Taking…" : n > 0 ? `Take ${n}` : "Take"}
          </button>
        </form>
      </Dialog>
    </div>
  );
}
