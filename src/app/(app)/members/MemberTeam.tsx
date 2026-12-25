"use client";

import { useState, useTransition } from "react";
import { SystemSelect, type TeamSystemOption } from "@/components/teams/SystemSelect";
import { SHOP_MACHINES } from "@/config/machines";
import { TEAMS, isTeam, type Team } from "@/config/teams";
import { setMemberMachines, setMemberTeam } from "./actions";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";

// Admins set any member's team and, for CAD Team, their subsystem; for Build Team, their machines.
export function MemberTeam({
  memberId,
  team,
  systemId,
  systems,
  machines,
}: {
  memberId: string;
  team: Team | null;
  systemId: string | null;
  systems: TeamSystemOption[];
  machines: string[];
}) {
  const [current, setCurrent] = useState({ team, systemId });
  const [pending, startTransition] = useTransition();

  function save(next: Team | null, nextSystem: string | null) {
    const before = current;
    setCurrent({ team: next, systemId: next === "cad" ? nextSystem : null });
    startTransition(async () => {
      const r = await safeAction(async (): Promise<{ error?: string }> => { await setMemberTeam(memberId, next, nextSystem); return {}; });
      if (r.error) {
        setCurrent(before);
        toast(r.error, true);
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        value={current.team ?? ""}
        disabled={pending}
        onChange={(e) => save(isTeam(e.target.value) ? e.target.value : null, current.systemId)}
        aria-label="Team"
        className="input w-36"
      >
        <option value="">No team</option>
        {TEAMS.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
      {current.team === "cad" && (
        <SystemSelect value={current.systemId} systems={systems} disabled={pending} onChange={(id) => save("cad", id)} className="w-40" />
      )}
      {current.team === "build" && <MemberMachines memberId={memberId} machines={machines} />}
    </div>
  );
}

// One button per Shop Fab machine; the pressed ones are the member's, first in their Work mode.
function MemberMachines({ memberId, machines }: { memberId: string; machines: string[] }) {
  const [mine, setMine] = useState(machines);
  const [, startTransition] = useTransition();
  const toggle = (id: string) => {
    const before = mine;
    const next = mine.includes(id) ? mine.filter((m) => m !== id) : [...mine, id];
    setMine(next);
    startTransition(async () => {
      const r = await safeAction(async (): Promise<{ error?: string }> => { await setMemberMachines(memberId, next); return {}; });
      if (r.error) {
        setMine(before);
        toast(r.error, true);
      }
    });
  };
  return (
    <div role="group" aria-label="Machines" className="flex flex-wrap items-center gap-1">
      {SHOP_MACHINES.map((m) => {
        const on = mine.includes(m.id);
        return (
          <button
            key={m.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(m.id)}
            className={`press min-h-7 rounded-full border px-2.5 text-xs font-semibold active:scale-[0.98] pointer-coarse:min-h-9 ${on ? "border-accent bg-accent text-white" : "border-line-strong text-fg-2 hover:border-accent/60"}`}
          >
            {m.name}
          </button>
        );
      })}
    </div>
  );
}
