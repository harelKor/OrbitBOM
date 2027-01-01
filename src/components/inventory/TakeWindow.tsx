"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { countStock } from "@/app/(app)/inventory/actions";
import { takeFromShelf, undoTake, type TakeAnswer, type TakeOptions } from "@/app/(app)/inventory/take-actions";
import { Dialog } from "@/components/Dialog";
import { useCan } from "@/components/shell/ModeContext";
import { announceUndone } from "@/components/shell/UndoRedo";
import { StepButton } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/Toaster";
import { COTS_IN_STOCK } from "@/config/cots";
import type { TakeTo, TakeUndo } from "@/lib/inventory/take";
import { leftOnShelf } from "@/lib/inventory/takePlan";
import { read } from "@/lib/reads";
import { safeAction } from "@/lib/safeAction";
import { localDay } from "./lending/dates";
import { OutButton } from "./OutButton";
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
const NEW = { prototype: "new:prototype", team: "new:team", use: "new:use", project: "new:project" } as const;
const ASK: Record<string, { label: string; placeholder: string }> = {
  [NEW.prototype]: { label: "Prototype's name", placeholder: "e.g. Roller intake" },
  [NEW.team]: { label: "Team number or name", placeholder: "e.g. 5654 or Almost Famous" },
  [NEW.use]: { label: "What is it for?", placeholder: "e.g. School open day" },
  [NEW.project]: { label: "Project's name", placeholder: "e.g. Pit cart" },
};
const PICKS = [2, 4, 6, 8]; // amounts one tap away

export function TakeButton({ item, className = "btn-primary min-h-11 active:scale-[0.98]", onTaken, onUndone }: { item: Takeable; className?: string; onTaken?: (count: number) => void; onUndone?: () => void }) {
  const work = useCan("work");
  const [open, setOpen] = useState(false);
  // The count said none: what the member says is there, taken from at once (Harel, 2027-01-01).
  const [counted, setCounted] = useState<number | null>(null);
  if (!work || !canTake(item)) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        title={item.inStock < 1 ? "The count says none are left" : "Take some off the shelf"}
        onClick={(e) => {
          e.stopPropagation();
          setCounted(null);
          setOpen(true);
        }}
      >
        Take
      </button>
      {open &&
        (item.inStock < 1 && counted === null ? (
          <CountFirst item={item} onClose={() => setOpen(false)} onCounted={setCounted} />
        ) : (
          <TakeWindow item={counted === null ? item : { ...item, inStock: Math.max(item.inStock, counted) }} onClose={() => setOpen(false)} onTaken={onTaken} onUndone={onUndone} />
        ))}
    </>
  );
}

// Take was grey at 0, so whoever held one in their hand took it and nobody knew. Now it asks how many there
// are; none = We're out.
function CountFirst({ item, onClose, onCounted }: { item: Takeable; onClose: () => void; onCounted: (n: number) => void }) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const n = /^\d+$/.test(text.trim()) ? Number(text) : 0;
  const save = () => {
    if (!n || busy) return;
    start(async () => {
      const r = await safeAction(() => countStock(item.id, n));
      if (r.error) return setError(r.error);
      onCounted(n);
    });
  };
  return (
    <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <Dialog open onClose={onClose} title="How many are there?" sheet>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <p translate="no" dir="auto" className="font-semibold break-words text-fg">{item.name}</p>
          <p className="text-sm text-muted">The count says none are left. Type how many are in the drawer.</p>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" aria-label="How many are there?" className="input h-12 w-full text-center font-mono text-2xl font-bold tabular-nums" />
          {error && <p className="text-sm text-bad">{error}</p>}
          <div className="flex gap-2">
            <OutButton itemId={item.id} left={0} className="btn min-h-12 flex-1 justify-center active:scale-[0.98]" onDone={onClose} />
            <button type="submit" disabled={!n || busy} className="btn-primary min-h-12 flex-1 justify-center active:scale-[0.98]">Next</button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

// Outlives the window: the toast's Undo is pressed after it closed.
async function undo(what: TakeUndo, onUndone?: () => void) {
  const r = await safeAction(() => undoTake(what));
  if (r.error) return toast(r.error, true);
  if ("undone" in r && r.undone && r.batchId) announceUndone(r.undone, r.batchId);
  toast(("message" in r && r.message) || "Undone.");
  onUndone?.();
}

function TakeWindow({ item, onClose, onTaken, onUndone }: { item: Takeable; onClose: () => void; onTaken?: (count: number) => void; onUndone?: () => void }) {
  const ids = useId();
  const [options, setOptions] = useState<TakeOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [count, setCount] = useState("1");
  const [picked, setPicked] = useState<string | null>(null);
  const [name, setName] = useState("");
  // The picked system's BOM may have these very units already: the server asks before it adds any.
  const [asking, setAsking] = useState<NonNullable<TakeAnswer["ask"]> | null>(null);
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

  // What can go there: what no system holds, and for a system maybe its own that arrived and nobody took
  // yet (the server knows which of its lines are those).
  const total = Math.floor(item.inStock);
  const theirs = place.startsWith("system:") ? (item.usage?.parts ?? []).filter((p) => p.systemId === place.slice(7)) : [];
  const units = (of: typeof theirs) => of.reduce((sum, p) => sum + p.quantity, 0);
  const left = leftOnShelf(item);
  const max = place ? Math.min(total, left + units(theirs.filter((p) => p.status === COTS_IN_STOCK))) : total;
  const needs = units(theirs.filter((p) => p.status !== COTS_IN_STOCK));
  const n = /^\d+$/.test(count.trim()) ? Number(count) : 0;
  const step = (d: number) => change(String(Math.max(1, Math.min(max, n + d))));
  const ready = !!options && n >= 1 && n <= max && !!place && (!ask || !!name.trim());

  const change = (to: string) => {
    setAsking(null);
    setCount(to);
  };
  const take = (own?: "same" | "extra") => {
    if (!ready || busy) return;
    const [kind, id] = place.split(":");
    const to: TakeTo =
      place === NEW.prototype
        ? { kind: "prototype", robotId: robot!.id, name: name.trim() }
        : place === NEW.team || place === NEW.use || place === NEW.project
          ? { kind: id as "team" | "use" | "project", name: name.trim() }
          : { kind: kind as "system" | "lend", id };
    start(async () => {
      setError(null);
      const r = await safeAction(() => takeFromShelf({ itemId: item.id, count: n, day: localDay(), to, own }));
      if (r.error) return setError(r.error);
      if ("ask" in r && r.ask) return setAsking(r.ask);
      try {
        localStorage.setItem(LAST, place);
      } catch {}
      const back = "undo" in r ? r.undo : undefined;
      if ("message" in r && r.message) toast(r.message, false, back && { label: "Undo", run: () => void undo(back, onUndone) });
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
                onChange={(e) => change(e.target.value)}
                onFocus={(e) => e.currentTarget.select()}
                inputMode="numeric"
                autoComplete="off"
                className="input h-12 w-24 text-center font-mono text-2xl font-semibold tabular-nums"
              />
              <StepButton step={1} size="xl" onClick={() => step(1)} disabled={n >= max} />
              <span className="text-sm text-muted tabular-nums">{`of ${left} on the shelf`}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-2">
              {PICKS.filter((c) => c <= max && c !== needs).map((c) => (
                <button key={c} type="button" className="btn min-h-9 min-w-11 justify-center font-mono tabular-nums active:scale-[0.98]" aria-pressed={n === c} onClick={() => change(String(c))}>{c}</button>
              ))}
              {needs > 0 && needs <= max && (
                <button type="button" className="btn min-h-9 tabular-nums active:scale-[0.98]" aria-pressed={n === needs} onClick={() => change(String(needs))}>{`All it needs: ${needs}`}</button>
              )}
            </div>
            {(n > max || total > left) && <p className={`mt-1.5 text-sm tabular-nums ${n > max ? "text-bad" : "text-muted"}`}>{total > left ? `${total - left} more are with systems` : `The count says only ${max} are left.`}</p>}
          </div>
          <div>
            <label className="label" htmlFor={`${ids}to`}>What for</label>
            <select id={`${ids}to`} className="input min-h-12" value={place} disabled={!options} onChange={(e) => {
              setAsking(null);
              setPicked(e.target.value);
            }}>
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
                <option value={NEW.project}>+ New project</option>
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
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
          {asking ? (
            <div role="alert" className="space-y-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3">
              <p className="font-semibold text-fg tabular-nums">{asking.already === 1 ? `${asking.place} has 1 of these on its BOM already.` : `${asking.place} has ${asking.already} of these on its BOM already.`}</p>
              <button type="button" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={busy} onClick={() => take("same")}>{busy ? "Taking…" : "I took those"}</button>
              {asking.more && <button type="button" className="btn min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={busy} onClick={() => take("extra")}>{`${n} more on top`}</button>}
            </div>
          ) : (
            <button type="submit" className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]" disabled={!ready || busy}>
              {busy ? "Taking…" : n > 0 ? `Take ${n}` : "Take"}
            </button>
          )}
        </form>
      </Dialog>
    </div>
  );
}
