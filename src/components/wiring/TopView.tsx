"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useTransition } from "react";
import { shareWiring } from "@/app/(app)/wiring-actions";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import type { WiringPage } from "@/lib/data/wiring";
import { safeAction } from "@/lib/safeAction";
import { allKeys, cableKey, countDone, nextStep, stepKeys } from "@/lib/wiring/ticks";
import type { WiringWeight } from "@/lib/wiring/weight";
import { components, type Component, type ComponentGroup } from "@/lib/wiring/view";
import { useWiring } from "./context";
import { CableList, Channel, Heading, Progress, size, Tick } from "./rows";

const GROUP: Record<ComponentGroup, string> = { power: "Power", control: "Control", can: "CAN devices", camera: "Cameras", motor: "Motors" };
export const kg = (g: number) => (g / 1000).toFixed(2);

// The general tab (Harel, 2027-01-01: "see everything … and just a general tab to manage everything"): the
// robot from above with every component named, what's done and what's next, what it all weighs, every
// component in lists, and which version the team sees.
export function TopView({ page, weight, robot, robotId, canManage, onWeight }: { page: WiringPage; weight: WiringWeight; robot: { cadG: number | null; limitKg: number | null }; robotId: string | null; canManage: boolean; onWeight: () => void }) {
  const { data, ticked, toStep } = useWiring();
  const groups = useMemo(() => components(data), [data]);
  const all = useMemo(() => allKeys(data), [data]);
  const total = countDone(all, ticked);
  const next = nextStep(data, ticked);
  const whole = robot.cadG === null ? null : robot.cadG + weight.totalG;
  const over = whole !== null && !!robot.limitKg && whole > robot.limitKg * 1000;
  return (
    <div className="@container">
    <div className="space-y-6">
      {page.moved.length > 0 && (
        <p className="rounded-xl border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          <span>The CAD changed since this wiring was made, in</span> <span translate="no">{page.moved.join(", ")}</span>
        </p>
      )}

      <div className="grid gap-4 @2xl:grid-cols-2 @5xl:grid-cols-3">
      <section className="flex flex-col justify-between gap-2 @5xl:col-span-2">
        <Progress {...total} />
        {next === null ? (
          <p className="text-sm font-semibold text-ok">Everything is wired</p>
        ) : (
          <button type="button" className="btn-primary h-11 w-full justify-start gap-2 active:scale-[0.98]" onClick={() => toStep(next)}>
            <span>{total.done ? "Next:" : "Start:"}</span>
            <span className="min-w-0 flex-1 truncate text-left" translate="no">
              {data.steps[next].t}
            </span>
            <Icon name="chevron" className="h-4 w-4" />
          </button>
        )}
      </section>

      <button type="button" onClick={onWeight} className="press block w-full rounded-xl border border-line bg-surface p-3 text-left hover:border-accent/50 active:scale-[0.98]">
        <span className="flex items-baseline gap-2">
          <span className="text-2xl font-semibold text-fg tabular-nums">{kg(weight.totalG)} kg</span>
          <span className="flex-1 text-sm text-muted">of wiring</span>
          <Icon name="chevron" className="h-4 w-4 text-subtle" />
        </span>
        <span className="mt-1 block text-sm">
          {whole === null ? (
            <span className="text-muted">Run the Design check on the CAD page to see the robot&apos;s total</span>
          ) : (
            <span className={over ? "font-semibold text-bad" : "text-fg-2"}>
              <span>Robot with its wiring:</span> <bdi dir="ltr" className="tabular-nums">{robot.limitKg ? `${kg(whole)} / ${robot.limitKg}` : kg(whole)} kg</bdi>
            </span>
          )}
        </span>
      </button>
      </div>

      {/* One column beside a wide 3D; a wider panel puts the boxes beside the motors, then the steps beside both
          (Harel, 2027-01-01). Whole stacks, so opening one component moves only what's under it. */}
      <div className="grid items-start gap-x-4 gap-y-6 @2xl:grid-cols-2 @5xl:grid-cols-3">
        <div className="@container min-w-0 space-y-6">{groups.filter((g) => g.group !== "motor").map(list)}</div>
        <div className="@container min-w-0 space-y-6">{groups.filter((g) => g.group === "motor").map(list)}</div>
        <div className="grid min-w-0 items-start gap-x-4 gap-y-6 @2xl:col-span-2 @2xl:grid-cols-2 @5xl:col-span-1 @5xl:grid-cols-1">
          <StepList />
          <div className="min-w-0 space-y-6">
            {data.notes.map(([title, notes]) => (
              <section key={title} className="space-y-2" translate="no">
                <Heading>{title}</Heading>
                <ul className="list-disc space-y-1.5 pl-5 text-sm text-fg-2">
                  {notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </section>
            ))}
            {canManage && robotId && <Versions page={page} robotId={robotId} />}
          </div>
        </div>
      </div>
    </div>
    </div>
  );
}

const list = (g: { group: ComponentGroup; items: Component[] }) => (
  <section key={g.group} className="space-y-2">
    <Heading right={<span className="text-xs text-subtle tabular-nums">{g.items.length}</span>}>{GROUP[g.group]}</Heading>
    <ul className="overflow-hidden rounded-xl border border-line bg-surface">
      {g.items.map((c) => (
        <ComponentRow key={c.name} c={c} />
      ))}
    </ul>
  </section>
);

function StepList() {
  const { data, ticked, toStep } = useWiring();
  return (
    <section className="min-w-0 space-y-2">
      <Heading>Steps</Heading>
      <ol className="overflow-hidden rounded-xl border border-line bg-surface">
        {data.steps.map((s, i) => (
          <li key={s.t} className="border-b border-line last:border-0">
            <button type="button" onClick={() => toStep(i)} className="press flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-raised">
              <span className="w-5 text-right text-xs text-subtle tabular-nums">{i + 1}</span>
              <span className="min-w-0 flex-1 text-fg" translate="no">
                {s.t}
              </span>
              <span className="w-20 shrink-0">
                <Progress {...countDone(stepKeys(data, i), ticked)} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ComponentRow({ c }: { c: Component }) {
  const { picked, pick, ticked } = useWiring();
  const open = picked?.box === c.name;
  const cables = countDone(c.cables.map(cableKey), ticked);
  return (
    <li id={`box-${c.name}`} className={`border-b border-line last:border-0 ${open ? "bg-accent/10" : ""}`}>
      <div className="flex items-center gap-1">
        <Tick keys={c.keys} label={c.group === "motor" ? `Wired: ${c.name}` : `On the robot: ${c.name}`} />
        <button type="button" aria-expanded={open} onClick={() => pick({ box: c.name, cables: c.cables.map((x) => x.id) })} className="press flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md pr-2 text-left text-sm">
          {c.power?.ch !== undefined && <Channel n={c.power.ch} />}
          <span className="min-w-0 flex-1 font-medium text-fg" translate="no">
            {c.name}
          </span>
          {c.power && (
            <span className="hidden shrink-0 text-xs text-subtle tabular-nums @xs:inline" translate="no">
              {size(c.power)}
            </span>
          )}
          {c.assumed && !open && <Badge tone="warn">Check place</Badge>}
          <span className={`shrink-0 text-xs tabular-nums ${cables.of && cables.done === cables.of ? "text-ok" : "text-muted"}`} title="Cables done">
            {cables.done}/{cables.of}
          </span>
          <Icon name="chevron" className={`h-4 w-4 shrink-0 text-subtle transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
        </button>
      </div>
      {open && (
        <div className="space-y-2 px-2 pb-2">
          {c.assumed && (
            <p className="px-1 text-xs text-warn" translate="no">
              {c.assumed}
            </p>
          )}
          <CableList cables={c.cables} />
        </div>
      )}
    </li>
  );
}

function Versions({ page, robotId }: { page: WiringPage; robotId: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const share = (id: string | null) =>
    start(async () => {
      const r = await safeAction(() => shareWiring(robotId, id));
      if (r.error) return toast(r.error, true);
      toast(id ? "The team sees it now" : "Hidden from the team");
      router.refresh();
    });
  return (
    <section className="space-y-2">
      <Heading>Versions</Heading>
      <ul className="overflow-hidden rounded-xl border border-line bg-surface text-sm">
        {page.versions.map((v) => (
          <li key={v.id} className={`flex items-center gap-2 border-b border-line px-3 py-2 last:border-0 ${v.id === page.version.id ? "bg-accent/10" : ""}`}>
            <Link href={`/robots/${robotId}/wiring?v=${v.id}`} className="min-w-0 flex-1 hover:underline">
              <span className="font-semibold text-fg">W{v.seq}</span>{" "}
              <span className="text-xs text-subtle">
                <LocalTime at={v.at} />
              </span>
              {v.note && (
                <span className="block text-xs text-muted" translate="no">
                  {v.note}
                </span>
              )}
            </Link>
            <button type="button" disabled={busy} className={`${v.shown ? "btn" : "btn-primary"} h-9 shrink-0 px-3`} onClick={() => share(v.shown ? null : v.id)}>
              {v.shown ? "Hide" : "Show to the team"}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
