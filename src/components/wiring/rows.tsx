"use client";

import { CheckIcon } from "@/components/ui/CheckBadge";
import { Checkbox } from "@/components/ui/Checkbox";
import { cableKey, isMade, madeKey } from "@/lib/wiring/ticks";
import type { Cable } from "@/lib/wiring/types";
import { legs } from "@/lib/wiring/view";
import { isPicked, useWiring } from "./context";

// A tick for some keys: on when all of them are done. Without the right to tick it only shows.
export function Tick({ keys, label }: { keys: string[]; label: string }) {
  const { ticked, ticks, tick } = useWiring();
  const done = keys.length > 0 && keys.every((k) => ticked.has(k));
  if (!tick) return <span className="flex w-9 shrink-0 justify-center pt-2.5">{done && <CheckIcon className="h-4 w-4 text-ok" />}</span>;
  const by = done ? ticks[keys[0]]?.name : null;
  return (
    <span className="shrink-0 pl-2.5" title={by ? `Done by ${by}` : undefined}>
      <Checkbox checked={done} onChange={(on) => tick(keys, on)} label={label} />
    </span>
  );
}

export const Channel = ({ n }: { n: number }) => (
  <span className="inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-fg px-1 text-xs font-semibold text-surface tabular-nums" title="PDP channel">
    {n}
  </span>
);

const Cut = ({ mm, pole }: { mm: number; pole?: "red" | "black" }) => (
  <span className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-fg tabular-nums">
    {pole && <span aria-label={pole === "red" ? "Red" : "Black"} className={`size-2 rounded-full ring-1 ring-fg/40 ${pole === "red" ? "bg-[#d3202a]" : "bg-[#1b1e24]"}`} />}
    {mm}
  </span>
);

export const size = (c: Cable) => [c.awg && `${c.awg} AWG`, c.breaker && `${c.breaker} A`, c.volts && `${c.volts} V`].filter(Boolean).join(" · ");

// One cable: a tick, where it goes, and each piece's length to cut. Pressing it shows it in the 3D.
// `bench`: the tick says it's made; everywhere else, that it's in the robot.
export function CableRow({ c, bench = false }: { c: Cable; bench?: boolean }) {
  const { picked, pick, ticked } = useWiring();
  const laid = ticked.has(cableKey(c));
  const made = isMade(c, ticked);
  const on = isPicked(picked, c);
  return (
    <li id={`cable-${c.id}`} className={`flex items-start gap-1 border-b border-line last:border-0 ${on ? "bg-accent/10" : ""}`}>
      {bench && laid ? (
        <span className="flex w-9 shrink-0 justify-center pt-2.5" title="In the robot">
          <CheckIcon className="h-4 w-4 text-ok" />
        </span>
      ) : (
        <Tick keys={[bench ? madeKey(c) : cableKey(c)]} label={bench ? `Made: ${c.name}` : `In the robot: ${c.name}`} />
      )}
      <button type="button" aria-pressed={on} onClick={() => pick({ cables: [c.id] })} className="press min-w-0 flex-1 rounded-md py-2 pr-2 text-left text-sm">
        <span className="flex items-center gap-2">
          {c.ch !== undefined && <Channel n={c.ch} />}
          <span className="min-w-0 flex-1 font-medium text-fg" translate="no">
            {c.name}
          </span>
          <span className="shrink-0 text-xs text-muted tabular-nums" translate="no">
            {size(c)}
          </span>
        </span>
        {(bench ? laid : made && !laid) && <span className={`block text-xs font-semibold ${laid ? "text-ok" : "text-info"}`}>{laid ? "In the robot" : "Made, not in the robot yet"}</span>}
        <span className="mt-1 block space-y-0.5 text-xs text-subtle">
          {legs(c.pieces).map((l, i) => (
            <span key={i} className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1" translate="no">
                {l.from} → {l.to}
              </span>
              {l.red !== undefined && <Cut mm={l.red} pole="red" />}
              {l.black !== undefined && <Cut mm={l.black} pole="black" />}
              {l.cut !== undefined && <Cut mm={l.cut} />}
            </span>
          ))}
        </span>
      </button>
    </li>
  );
}

export const CableList = ({ cables, bench }: { cables: Cable[]; bench?: boolean }) => (
  <ul className="overflow-hidden rounded-xl border border-line bg-surface">
    {cables.map((c) => (
      <CableRow key={c.id} c={c} bench={bench} />
    ))}
  </ul>
);

export function Progress({ done, of }: { done: number; of: number }) {
  const all = of > 0 && done >= of;
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
        <span className={`block h-full rounded-full ${all ? "bg-emerald-500" : "bg-accent"}`} style={{ width: `${of ? (done / of) * 100 : 0}%` }} />
      </span>
      <span className={`text-xs tabular-nums ${all ? "font-semibold text-ok" : "text-muted"}`}>
        {done}/{of}
      </span>
    </span>
  );
}

export const Heading = ({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) => (
  <div className="flex items-baseline gap-2">
    <h2 className="flex-1 text-base font-semibold text-fg">{children}</h2>
    {right}
  </div>
);
