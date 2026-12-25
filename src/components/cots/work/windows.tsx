"use client";

import { useState, useSyncExternalStore } from "react";
import type { ReceivedPlace } from "@/app/(app)/cots/actions";
import { Dialog } from "@/components/Dialog";
import { FindButton } from "@/components/map/FindButton";
import { StepButton } from "@/components/ui/Stepper";
import { rowAmount, type Row } from "@/lib/orders/rows";
import type { ReceiveLine, Rest } from "@/lib/parts/receive";
import { orderPicture } from "../CotsCard";
import { Icon } from "@/components/ui/Icon";

// The windows of the Orders page: bought (with its delivery date), counting a box in, where to put
// it, and sending a part back to New with a reason.

const noop = () => () => {};
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayText = (due: string) => `${Number(due.slice(8, 10))} ${MONTHS[Number(due.slice(5, 7)) - 1]}`;
// A delivery date as "3 Jan", and whether it has passed (null on the server, so hydration matches).
export function useDayOf(due: string | null) {
  const today = useSyncExternalStore(noop, () => iso(new Date()), () => null);
  return { text: due ? dayText(due) : "", late: !!due && !!today && due < today };
}

export function BoughtWindow({ name, rows, due: was, usual, moving, onClose, onSave }: { name: string; rows: Row[]; due: string | null; usual?: number; moving: boolean; onClose: () => void; onSave: (due: string | null) => void }) {
  const [due, setDue] = useState(was ?? "");
  const [now] = useState(() => Date.now());
  const inDays = (n: number) => iso(new Date(now + n * 86_400_000));
  return (
    <Dialog open onClose={onClose} title={moving ? "When will it arrive?" : "Delivery date"} sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(due || null);
        }}
      >
        <p className="text-sm text-muted">
          <span translate="no" className="font-semibold text-fg">
            {name}
          </span>
          {rows.length === 1 ? ", 1 thing" : `, ${rows.length} things`}
        </p>
        <div className="grid grid-cols-3 gap-2">
          {[
            { n: 3, label: "3 days" },
            { n: 7, label: "A week" },
            { n: 14, label: "2 weeks" },
          ].map((o) => (
            <button key={o.n} type="button" aria-pressed={due === inDays(o.n)} onClick={() => setDue(inDays(o.n))} className={`press min-h-12 rounded-xl border text-base font-semibold ${due === inDays(o.n) ? "border-accent bg-accent/10" : "border-line-strong"}`}>
              {o.label}
            </button>
          ))}
        </div>
        {/* What this vendor's past orders took (lib/orders/usual.ts). */}
        {usual && (
          <button type="button" aria-pressed={due === inDays(usual)} onClick={() => setDue(inDays(usual))} className={`press min-h-12 w-full rounded-xl border text-base font-semibold ${due === inDays(usual) ? "border-accent bg-accent/10" : "border-line-strong"}`}>
            {usual === 1 ? "Usually 1 day from here" : `Usually ${usual} days from here`}
          </button>
        )}
        <label className="block text-sm text-muted">
          Or a date
          <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="input mt-1 min-h-12 text-base" />
        </label>
        <button type="submit" className="btn-primary min-h-12 w-full justify-center text-base">
          {moving ? (due ? "Save: it's on the way" : "It's on the way, no date") : "Save"}
        </button>
      </form>
    </Dialog>
  );
}

const RESTS: { id: Rest; label: string }[] = [
  { id: "coming", label: "Still coming" },
  { id: "again", label: "Buy again" },
  { id: "drop", label: "Not needed" },
];

export function ReceiveWindow({ name, rows, nameOf, busy, onClose, onSave }: { name: string; rows: Row[]; nameOf: (row: Row) => string; busy: boolean; onClose: () => void; onSave: (lines: ReceiveLine[]) => void }) {
  const [got, setGot] = useState<Record<string, number>>(() => Object.fromEntries(rows.map((r) => [r.key, rowAmount(r)])));
  const [rest, setRest] = useState<Record<string, Rest>>({});
  const set = (key: string, n: number) => setGot((g) => ({ ...g, [key]: Math.max(0, Math.min(100000, n)) }));
  // A line with none here and still coming has nothing to save.
  const lines = rows
    .map((r) => ({ ids: r.members.map((m) => m.id), got: got[r.key] ?? 0, expect: rowAmount(r), rest: rest[r.key] ?? "coming" }) satisfies ReceiveLine)
    .filter((l) => l.got > 0 || l.rest !== "coming" || l.expect === 0);
  const pieces = lines.reduce((n, l) => n + l.got, 0);
  return (
    <Dialog open onClose={onClose} title="What came?" sheet>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          <span translate="no" className="font-semibold text-fg">
            {name}
          </span>
          . Count each thing; change the number if some are missing.
        </p>
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {rows.map((r) => {
            const n = got[r.key] ?? 0;
            const ordered = rowAmount(r);
            const picture = orderPicture(r.part);
            const missing = ordered - n;
            return (
              <li key={r.key} className="space-y-2 p-3">
                <div className="flex items-center gap-3">
                  <span className="thumb-well thumb-cots flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg">
                    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
                    {picture ? <img src={picture} alt="" className="h-full w-full object-contain p-1" /> : <Icon name="box" className="h-5 w-5 text-slate-400" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span translate="no" dir="auto" className="line-clamp-2 text-sm font-bold">
                      {nameOf(r)}
                    </span>
                    <span className="block text-sm text-muted">{`${ordered} ordered`}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <StepButton step={-1} size="lg" quiet disabled={n === 0} onClick={() => set(r.key, n - 1)} />
                    <input
                      value={String(n)}
                      onChange={(e) => set(r.key, Number(e.target.value.replace(/[^\d]/g, "")) || 0)}
                      onFocus={(e) => e.currentTarget.select()}
                      inputMode="numeric"
                      aria-label={`How many of ${nameOf(r)} came`}
                      className="input h-11 w-14 px-1 text-center font-mono text-lg font-bold tabular-nums"
                    />
                    <StepButton step={1} size="lg" quiet onClick={() => set(r.key, n + 1)} />
                  </span>
                </div>
                {missing > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">{missing === 1 ? "1 is missing:" : `${missing} are missing:`}</p>
                    <div role="radiogroup" aria-label={`The missing ${nameOf(r)}`} className="grid grid-cols-3 gap-1.5">
                      {RESTS.map((o) => {
                        const on = (rest[r.key] ?? "coming") === o.id;
                        return (
                          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => setRest((s) => ({ ...s, [r.key]: o.id }))} className={`press min-h-11 rounded-lg border px-1 text-sm font-semibold ${on ? "border-accent bg-accent/10" : "border-line-strong text-fg-2"}`}>
                            {o.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <button type="button" disabled={busy || !lines.length} onClick={() => onSave(lines)} className="btn-primary min-h-12 w-full justify-center text-base">
          {pieces ? `Put ${pieces} on the shelf` : "Save"}
        </button>
      </div>
    </Dialog>
  );
}

export function PutHereWindow({ places, onClose }: { places: ReceivedPlace[]; onClose: () => void }) {
  return (
    <Dialog open onClose={onClose} title="Counted in. Put them here" sheet>
      <div className="space-y-3">
        <ul className="divide-y divide-line rounded-2xl border border-line">
          {places.map((p) => (
            <li key={p.itemId} className="flex min-h-14 items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1">
                <span translate="no" dir="auto" className="block text-base font-bold break-words">
                  {p.name}
                </span>
                {!p.locationId && <span className="block text-sm text-muted">No place yet</span>}
              </span>
              <span className="font-mono text-lg font-bold tabular-nums">{`×${p.got}`}</span>
              <FindButton placeId={p.locationId} title={`Where does ${p.name} go?`} className="press flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-accent text-accent dark:text-fg" />
            </li>
          ))}
        </ul>
        <button type="button" onClick={onClose} className="btn-primary min-h-12 w-full justify-center text-base">
          Done
        </button>
      </div>
    </Dialog>
  );
}

export function SendBackWindow({ name, onClose, onSend }: { name: string; onClose: () => void; onSend: (why: string) => void }) {
  const [why, setWhy] = useState("");
  return (
    <Dialog open onClose={onClose} title="Send back to New" sheet>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (why.trim()) onSend(why.trim());
        }}
      >
        <p translate="no" className="text-sm font-semibold">
          {name}
        </p>
        <label className="block text-sm text-muted">
          Why? The CAD Team sees this on the part.
          <textarea dir="auto" value={why} onChange={(e) => setWhy(e.target.value)} rows={2} placeholder="Wrong size, too expensive…" className="input mt-1" />
        </label>
        <button type="submit" disabled={!why.trim()} className="btn-primary min-h-12 w-full justify-center text-base">
          Send back
        </button>
      </form>
    </Dialog>
  );
}
