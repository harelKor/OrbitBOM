"use client";

import { useMemo, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { countDone, isMade, nextStep, stepKeys } from "@/lib/wiring/ticks";
import { cableGroups, canLines, pdpSides } from "@/lib/wiring/view";
import type { Cable, WeightGroup } from "@/lib/wiring/types";
import type { Weighed, WiringWeight } from "@/lib/wiring/weight";
import { useWiring } from "./context";
import { CableList, Channel, Heading, Progress, Tick } from "./rows";
import { kg } from "./TopView";

// One step at a time: what to do, its boxes and cables to tick, and on to the next.
export function BuildTab({ step }: { step: number }) {
  const { data, ticked, ticks, tick, toStep } = useWiring();
  const s = data.steps[step];
  const keys = stepKeys(data, step);
  const count = countDone(keys, ticked);
  const done = count.done === count.of;
  const cables = s.c.flatMap((id) => data.cables.filter((c) => c.id === id));
  const last = done ? keys.map((k) => ticks[k]).sort((a, b) => b.at.localeCompare(a.at))[0] : null;
  const next = nextStep(data, ticked, step);
  const arrow = "btn h-11 w-11 shrink-0 justify-center px-0 active:scale-[0.98] disabled:opacity-40";
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button type="button" className={arrow} disabled={!step} onClick={() => toStep(step - 1)} aria-label="Step before">
          <Icon name="chevron" className="h-4 w-4 rotate-180" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <p className="text-xs text-subtle tabular-nums">{`Step ${step + 1} of ${data.steps.length}`}</p>
          <h2 className="text-lg leading-tight font-semibold text-fg" translate="no">
            {s.t}
          </h2>
        </div>
        <button type="button" className={arrow} disabled={step === data.steps.length - 1} onClick={() => toStep(step + 1)} aria-label="Next step">
          <Icon name="chevron" className="h-4 w-4" />
        </button>
      </div>
      {count.of > 1 && <Progress {...count} />}
      <div className="space-y-2 text-sm text-fg-2" translate="no">
        <p>{s.say}</p>
        {s.do.length > 0 && (
          <ul className="list-disc space-y-1.5 pl-5">
            {s.do.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        )}
      </div>
      {!!s.boxes?.length && (
        <ul className="overflow-hidden rounded-xl border border-line bg-surface">
          {s.boxes.map((name) => (
            <BoxRow key={name} name={name} />
          ))}
        </ul>
      )}
      {cables.length > 0 && (
        <>
          <CutNote />
          <CableList cables={cables} />
        </>
      )}
      {last && (
        <p className="text-sm text-ok">
          <span>Done</span>
          {last.name && <span translate="no"> · {last.name}</span>} · <LocalTime at={last.at} style="ago" />
        </p>
      )}
      {tick && (
        <div className="sticky -bottom-4 -mx-4 -mb-4 flex gap-2 border-t border-line bg-surface/95 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
          {done ? (
            <>
              <button
                type="button"
                className="btn h-11 flex-1 justify-center active:scale-[0.98]"
                onClick={async () => {
                  if (await askConfirm({ title: "Is this step not done?", body: keys.length === 1 ? "Its tick goes." : `All ${keys.length} of its ticks go.`, confirm: "Not done" })) tick(keys, false);
                }}
              >
                Not done
              </button>
              {next !== null && (
                <button type="button" className="btn-primary h-11 flex-1 justify-center active:scale-[0.98]" onClick={() => toStep(next)}>
                  {`Go to step ${next + 1}`}
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              className="btn-primary h-11 flex-1 justify-center active:scale-[0.98]"
              onClick={() => {
                tick(keys.filter((k) => !ticked.has(k)), true);
                // A step a friend finished already is passed over: "Not done" used to come up under the same finger.
                if (next !== null) toStep(next);
              }}
            >
              Step done
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BoxRow({ name }: { name: string }) {
  const { data, picked, pick } = useWiring();
  const box = data.boxes.find((b) => b.name === name);
  const on = picked?.box === name;
  return (
    <li className={`flex items-start gap-1 border-b border-line last:border-0 ${on ? "bg-accent/10" : ""}`}>
      <Tick keys={[`b:${name}`]} label={`On the robot: ${name}`} />
      <button type="button" aria-pressed={on} onClick={() => pick({ box: name, cables: [] })} className="press min-h-9 flex-1 rounded-md py-2 pr-2 text-left text-sm pointer-coarse:min-h-11" translate="no">
        <span className="font-medium text-fg">{name}</span>
        {box?.assumed && <span className="block text-xs text-warn">{box.assumed}</span>}
      </button>
    </li>
  );
}

const CutNote = () => <p className="text-xs text-muted">Lengths to cut, in mm, with spare already in them. Press a cable to see it on the robot.</p>;

const GROUP: Record<string, string> = { main: "Main power", power: "Power from the PDP", small: "Small loads", net: "Ethernet", usb: "USB" };

export function CablesTab() {
  const { data, ticked } = useWiring();
  const [find, setFind] = useState("");
  const groups = useMemo(() => cableGroups(data, find), [data, find]);
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <input type="search" className="input h-10 w-full" placeholder="Find a cable or channel" aria-label="Find a cable or channel" value={find} onChange={(e) => setFind(e.target.value)} />
        <p className="text-xs text-muted">Tick a cable here once it&apos;s cut and crimped. Tick it in Build once it&apos;s in the robot.</p>
        <CutNote />
      </div>
      {groups.map((g) => (
        <section key={g.group} className="space-y-2">
          <Heading right={<Count cables={g.cables} ticked={ticked} />}>{g.bus ? <Bus name={g.group} /> : (GROUP[g.group] ?? g.group)}</Heading>
          <CableList cables={g.cables} bench />
        </section>
      ))}
      {!groups.length && <p className="text-sm text-muted">No cable with that name.</p>}
    </div>
  );
}

const Count = ({ cables, ticked }: { cables: Cable[]; ticked: ReadonlySet<string> }) => {
  const made = cables.filter((c) => isMade(c, ticked)).length;
  return (
    <span className="text-xs text-subtle tabular-nums" title="Made">
      {made}/{cables.length}
    </span>
  );
};
const Bus = ({ name }: { name: string }) => (
  <>
    <span>CAN line</span> <span translate="no">{name}</span>
  </>
);

// Which cable is on each channel, and each CAN line in order: to read while standing at the robot.
export function MapTab() {
  const { data, picked, pick } = useWiring();
  const sides = useMemo(() => pdpSides(data), [data]);
  const lines = useMemo(() => canLines(data), [data]);
  const side = (title: string, rows: typeof sides.left) => (
    <div className="min-w-0 space-y-1.5">
      <h3 className="text-xs font-semibold text-muted">{title}</h3>
      <ul className="overflow-hidden rounded-xl border border-line bg-surface">
        {rows.map(({ ch, cable }) => (
          <li key={ch} className={`border-b border-line last:border-0 ${cable && picked?.cables[0] === cable.id ? "bg-accent/10" : ""}`}>
            <button type="button" disabled={!cable} onClick={() => cable && pick({ cables: [cable.id] })} className="press flex min-h-11 w-full items-center gap-2 px-2 text-left text-xs">
              <Channel n={ch} />
              {cable ? (
                <span className="min-w-0 flex-1" translate="no">
                  <span className="block leading-tight font-medium text-fg">{cable.name}</span>
                  <span className="text-subtle tabular-nums">{`${cable.breaker} A · ${cable.awg} AWG`}</span>
                </span>
              ) : (
                <span className="text-subtle">Empty</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <Heading>PDP channels</Heading>
        <p className="text-xs text-muted">As you stand in front of the robot and look down at it, front edge first.</p>
        <div className="grid grid-cols-2 gap-2">
          {side("Robot's left side", sides.left)}
          {side("Robot's right side", sides.right)}
        </div>
      </section>
      <section className="space-y-3">
        <Heading>CAN order</Heading>
        <div className="grid grid-cols-2 items-start gap-2">
          {lines.map((l) => (
            <div key={l.bus} className="min-w-0 space-y-1.5">
              <h3 className="text-xs font-semibold text-muted">
                <Bus name={l.bus} />
              </h3>
              <ol className="rounded-xl border border-line bg-surface px-2 py-1 text-xs">
                {l.stops.map((name, i) => (
                  <li key={name} className="flex min-h-9 items-center gap-2">
                    <span className="w-4 text-right text-subtle tabular-nums">{i + 1}</span>
                    <button type="button" className="press min-h-9 min-w-0 flex-1 text-left font-medium text-fg hover:underline" onClick={() => pick({ cables: [l.cables[Math.max(0, i - 1)].id] })}>
                      <span translate="no">{name}</span>
                      {/* The first device has its own inside (roboRIO, CANivore). */}
                      {i === l.stops.length - 1 && <span className="block font-normal text-subtle">120 Ω here</span>}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

const WEIGHT: Record<WeightGroup, string> = { wire: "Wire", connector: "Connectors", holding: "Ties and hubs", box: "Boxes" };

// What to prepare, then what it weighs. `onWeigh` null: only looking.
export function PartsTab({ weight, onWeigh, weightRef }: { weight: WiringWeight; onWeigh: ((name: string, grams: number | null) => void) | null; weightRef: React.Ref<HTMLElement> }) {
  const { data } = useWiring();
  return (
    <div className="space-y-6">
      {data.parts.map(([title, rows]) => (
        <section key={title} className="space-y-2" translate="no">
          <Heading>{title}</Heading>
          <ul className="overflow-hidden rounded-xl border border-line bg-surface text-sm">
            {rows.map(([name, amount]) => (
              <li key={name} className="flex gap-3 border-b border-line px-3 py-2 last:border-0">
                <span className="min-w-0 flex-1 text-fg-2">{name}</span>
                <span className="text-right font-semibold text-fg tabular-nums">{amount}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <section ref={weightRef} className="scroll-mt-4 space-y-3">
        <Heading right={<span className="text-base font-semibold text-fg tabular-nums">{kg(weight.totalG)} kg</span>}>Weight</Heading>
        <p className="text-xs text-muted">
          <span>What the wiring adds to the robot; the CAD has none of it.</span>{" "}
          {weight.guessedG > 0 && (
            <span>
              {`${kg(weight.guessedG)} kg of it is estimated.`} {onWeigh && <span>Put one on a scale and press its weight to type it: every robot uses it.</span>}
            </span>
          )}
        </p>
        {weight.groups.map((g) => (
          <div key={g.group} className="space-y-1.5">
            <div className="flex text-xs font-semibold text-muted">
              <h3 className="flex-1">{WEIGHT[g.group]}</h3>
              <span className="tabular-nums">{kg(g.g)} kg</span>
            </div>
            <WeightList rows={g.rows} onWeigh={onWeigh} />
          </div>
        ))}
        {weight.apart.length > 0 && (
          <div className="space-y-1.5">
            <h3 className="text-xs font-semibold text-muted">Not counted here</h3>
            <ul className="overflow-hidden rounded-xl border border-line bg-surface text-sm">
              {weight.apart.map((r) => (
                <li key={r.name} className="flex gap-3 border-b border-line px-3 py-2 last:border-0">
                  <span className="min-w-0 flex-1 text-fg-2" translate="no">
                    {r.name}
                  </span>
                  <span className="text-xs text-subtle">{r.battery ? "Comes out with the battery" : "Already in the CAD's weight"}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

const WeightList = ({ rows, onWeigh }: { rows: Weighed[]; onWeigh: ((name: string, grams: number | null) => void) | null }) => (
  <ul className="overflow-hidden rounded-xl border border-line bg-surface text-sm">
    {rows.map((r) => (
      <WeightLine key={r.name} r={r} onWeigh={onWeigh} />
    ))}
  </ul>
);

const each = (g: number) => (g >= 100 ? String(Math.round(g)) : String(Math.round(g * 10) / 10));

function WeightLine({ r, onWeigh }: { r: Weighed; onWeigh: ((name: string, grams: number | null) => void) | null }) {
  const [text, setText] = useState<string | null>(null);
  const unsure = r.from === "estimate" && !r.typed;
  const unit = r.unit === "m" ? "g a metre" : "g each";
  return (
    <li className="border-b border-line px-3 py-1.5 last:border-0">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 leading-tight">
          <span className="text-fg-2" translate="no">
            {r.name}
          </span>
          <span className="block text-xs text-subtle tabular-nums">{r.unit === "m" ? `${r.amount} m` : `× ${r.amount}`}</span>
        </span>
        <button type="button" disabled={!onWeigh} onClick={() => setText(text === null ? each(r.eachG) : null)} className="press min-h-9 rounded-md px-1 text-right leading-tight enabled:hover:bg-raised pointer-coarse:min-h-11">
          <span className="block font-semibold text-fg tabular-nums">{Math.round(r.g)} g</span>
          <span className={`block text-xs tabular-nums ${unsure ? "text-warn" : "text-subtle"}`}>
            <bdi dir="ltr">
              {each(r.eachG)} {unit}
            </bdi>
            {" · "}
            <span>{r.typed ? "weighed" : r.from}</span>
          </span>
        </button>
      </div>
      {text !== null && onWeigh && (
        <form
          className="flex flex-wrap items-center gap-2 pt-1 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(text.replace(",", "."));
            if (!(n > 0)) return toast("Type the weight in grams.", true);
            onWeigh(r.name, n);
            setText(null);
          }}
        >
          <input className="input h-9 w-24 tabular-nums" inputMode="decimal" autoFocus aria-label="Grams" value={text} onChange={(e) => setText(e.target.value)} />
          <span className="flex-1 text-xs text-muted">{unit}</span>
          {r.typed && (
            <button
              type="button"
              className="btn h-9 px-3"
              onClick={() => {
                onWeigh(r.name, null);
                setText(null);
              }}
            >
              Back to the estimate
            </button>
          )}
          <button className="btn-primary h-9 px-3">Save</button>
        </form>
      )}
    </li>
  );
}
