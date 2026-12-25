"use client";

import { useMemo, useOptimistic, useTransition } from "react";
import { BomProvider, type InventoryName } from "@/components/bom/BomContext";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { partTitle, type CardPart } from "@/components/bom/types";
import { usePermissions } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { StatusPill } from "@/components/ui/StatusPill";
import { toast } from "@/components/ui/Toaster";
import { IN_ROBOT, inRobotOf, isInRobot, neededInRobot } from "@/lib/assembly/inRobot";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { usePartSave } from "@/components/bom/usePartSave";
import { useSavedAhead } from "@/components/bom/useSavedAhead";

type Group = { key: string; name: string; position: number; parts: CardPart[] };

// The Assembly parts page's body (Harel, 2026-12-13): the parts sent to assembly, by system and
// then by sub-assembly (the team's, from the Assembly page; parts straight in the system first), each with its
// In Robot count. Parts all in the robot sink to the bottom of their group, checked. A Project's
// parts (`flat`) skip the system heading. A tap on a part opens its window.
export function AssemblyParts({
  robotId,
  parts,
  systems,
  subOf,
  flat,
  inventory,
  isAdmin,
}: {
  robotId: string;
  parts: CardPart[];
  systems: { id: string; name: string }[];
  subOf: Record<string, { code: string; name: string; position: number }>; // part id → its sub-assembly
  flat: boolean;
  inventory: InventoryName[];
  isAdmin: boolean;
}) {
  const show = (state: typeof parts, { id, changes }: { id: string; changes: PartChanges }) =>
    state.map((p) => (p.id === id ? { ...p, ...planPartUpdate(p, changes, "ui").set } : p));
  const [saved, ahead] = useSavedAhead(parts, parts, show);
  const [optimistic, addOptimistic] = useOptimistic(saved, show);
  const [, start] = useTransition();
  const savePart = usePartSave();
  const save = (id: string) => (changes: PartChanges) =>
    start(async () => {
      addOptimistic({ id, changes });
      const r = await savePart([id], changes, ahead({ id, changes }));
      if (r.error) toast(`Couldn't save: ${r.error}`, true);
    });

  // Taken off assembly in this visit: gone from the page once saved.
  const listed = optimistic.filter((p) => p.assemblySentAt);
  const bySystem = useMemo(() => {
    const out: { id: string; name: string; groups: Group[]; total: number; done: number }[] = [];
    for (const s of systems) {
      const own = listed.filter((p) => p.systemId === s.id);
      if (!own.length) continue;
      const groups = new Map<string, Group>();
      for (const p of own) {
        const sub = subOf[p.id];
        const key = sub?.code ?? "";
        if (!groups.has(key)) groups.set(key, { key, name: sub?.name ?? "In the system", position: sub?.position ?? -1, parts: [] });
        groups.get(key)!.parts.push(p);
      }
      // Parts straight in the system first, then the sub-assemblies in the team's order; in each,
      // what's left to build first.
      const sorted = [...groups.values()].sort((a, b) => a.position - b.position || a.key.localeCompare(b.key));
      for (const g of sorted) g.parts.sort((a, b) => Number(isInRobot(a)) - Number(isInRobot(b)) || (a.partNumber ?? partTitle(a)).localeCompare(b.partNumber ?? partTitle(b)));
      out.push({ id: s.id, name: s.name, groups: sorted, total: own.length, done: own.filter((p) => isInRobot(p)).length });
    }
    return out;
  }, [listed, systems, subOf]);

  const total = listed.length;
  const done = listed.filter((p) => isInRobot(p)).length;

  return (
    <BomProvider value={{ inventory, isAdmin, robotId }}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-baseline gap-x-3 text-sm text-muted tabular-nums">
          <span>
            <span className="text-2xl font-bold text-fg">{done}</span>/{total} parts in the robot
          </span>
        </div>
        {total === 0 && (
          <p className="rounded-lg border border-dashed border-line-strong p-8 text-center text-sm text-muted">
            No parts at assembly yet. On a system page, press <span className="font-semibold">Send to assembly</span> and pick the parts in stock, or open a part and press Send to assembly.
          </p>
        )}
        {bySystem.map((s) => (
          <section key={s.id} className="space-y-3">
            {!flat && (
              <h2 className="flex items-baseline gap-2 text-lg font-semibold">
                <span translate="no">{s.name}</span>
                <span className="text-sm font-normal text-subtle tabular-nums">
                  {s.done}/{s.total} in
                </span>
              </h2>
            )}
            <div className="grid gap-3 lg:grid-cols-2">
              {s.groups.map((g) => (
                <div key={g.key} className="panel overflow-hidden">
                  <div className="flex items-center gap-2 border-b border-line px-3 py-2">
                    {/* A sub-assembly's name is the team's; "In the system" is the app's (Hebrew mode). */}
                    <span translate={g.key ? "no" : undefined} className="min-w-0 flex-1 truncate text-sm font-semibold text-fg-2">
                      {g.name}
                    </span>
                    <span className="text-xs text-subtle tabular-nums">
                      {g.parts.filter((p) => isInRobot(p)).length}/{g.parts.length}
                    </span>
                  </div>
                  <ul className="divide-y divide-line">
                    {g.parts.map((p) => (
                      <PartRow key={p.id} part={p} save={save(p.id)} />
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </BomProvider>
  );
}

function PartRow({ part, save }: { part: CardPart; save: (c: PartChanges) => void }) {
  const { canWork } = usePermissions();
  const open = usePartDetails(part, save);
  const count = inRobotOf(part);
  const needed = neededInRobot(part);
  const all = isInRobot(part);
  const btn = "btn h-8 w-8 justify-center px-0 text-base font-bold active:scale-[0.98] pointer-coarse:h-9 pointer-coarse:w-9";
  return (
    <li className={`flex items-center gap-2.5 px-3 py-2 ${all ? "bg-purple-500/5" : ""}`}>
      <button type="button" onClick={open} className="press flex min-w-0 flex-1 items-center gap-2.5 text-left active:scale-[0.98]">
        <span className="thumb-well flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-md">
          {part.thumbUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links, not optimisable
            <img src={part.thumbUrl} alt="" loading="lazy" className="h-full w-full object-contain p-1" />
          ) : (
            <Icon name="cube" className="h-5 w-5 text-subtle" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span dir="auto" translate="no" className={`block truncate text-sm font-semibold ${all ? "text-muted" : "text-fg"}`}>
            {partTitle(part)}
          </span>
          <span className="block truncate text-xs text-subtle tabular-nums">
            {part.partNumber ?? (part.classification === "cots" ? "COTS" : "")} ×{part.quantity}
          </span>
        </span>
      </button>
      {all && <StatusPill status={IN_ROBOT} />}
      {canWork ? (
        <span className="flex shrink-0 items-center gap-1.5">
          <button type="button" className={btn} disabled={count === 0} onClick={() => save({ add: { inRobot: -1 } })} aria-label={`One less ${partTitle(part)} in the robot`}>
            −
          </button>
          <span className={`w-10 text-center font-mono text-sm font-semibold tabular-nums ${all ? "text-purple-600" : ""}`}>
            {count}/{needed}
          </span>
          <button type="button" className={btn} disabled={all} onClick={() => save(count + 1 >= needed ? { allInRobot: true } : { add: { inRobot: 1 } })} aria-label={`One more ${partTitle(part)} in the robot`}>
            +
          </button>
          {!all && needed > 1 && (
            <button type="button" className="btn h-8 px-2 text-xs active:scale-[0.98] pointer-coarse:h-9" onClick={() => save({ allInRobot: true })}>
              All
            </button>
          )}
        </span>
      ) : (
        <span className="font-mono text-sm tabular-nums">
          {count}/{needed}
        </span>
      )}
    </li>
  );
}
