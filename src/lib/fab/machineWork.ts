// How many parts wait at each Shop Fab machine with nobody on them, for the evening notification
// (Harel, 2026-12-31). Pure.
import { areaOfMachine } from "@/config/machines";
import { batchWaiting, fabStage, isWaiting, stockOf } from "@/lib/fab";
import { isMidQa, statusMachine, type StatusInput } from "@/lib/status";

export type WorkPart = StatusInput & { id: string; robotId: string; material: string | null };
export type WorkBatch = { machine: string | null; madeBy: string | null; partIds: readonly string[] };
export type MachineWork = { robotId: string; machine: string; parts: number };

// The parts "I'm on it" could start now, as Shop Fab's Work page shows them (buildWork). Left out: a batch
// that has a maker, one somebody is already making, and a loose part with no material yet.
export function waitingAtMachines(parts: readonly WorkPart[], batches: readonly WorkBatch[]): MachineWork[] {
  const machineOf = (p: WorkPart) => (fabStage(p) && !isMidQa(p) ? statusMachine(p) : null);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const free: WorkPart[] = [];
  const batched = new Set<string>();
  for (const b of batches) {
    if (!b.machine || areaOfMachine(b.machine)) continue;
    const members = b.partIds.flatMap((id) => byId.get(id) ?? []);
    // One that moved on to its next machine waits there like a loose part.
    for (const p of members) if (machineOf(p) === b.machine) batched.add(p.id);
    if (!b.madeBy) free.push(...batchWaiting(b.machine, members).filter((p) => !isMidQa(p)));
  }
  free.push(...parts.filter((p) => !batched.has(p.id) && machineOf(p) && isWaiting(p) && stockOf(p)));
  const out = new Map<string, MachineWork>();
  for (const p of free) {
    const machine = statusMachine(p)!;
    const key = `${p.robotId}:${machine}`;
    const at = out.get(key) ?? { robotId: p.robotId, machine, parts: 0 };
    at.parts++;
    out.set(key, at);
  }
  return [...out.values()];
}
