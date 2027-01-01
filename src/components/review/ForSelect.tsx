"use client";

import { useEffect, useState } from "react";

type Person = { id: string; name: string; team: "build" | "cad" | null; isMentor: boolean };
type Team = { me: string; people: Person[] };

// Asked once per page load; one that failed is asked again by the next one that needs it.
let team: Promise<Team | null> | null = null;
const readTeam = () =>
  (team ??= fetch("/api/members/team")
    .then((r) => (r.ok ? (r.json() as Promise<Team>) : null))
    .catch(() => null)
    .then((t) => {
      if (!t) team = null;
      return t;
    }));
function useTeam() {
  const [t, setT] = useState<Team | null>(null);
  useEffect(() => {
    let live = true;
    void readTeam().then((x) => live && setT(x));
    return () => {
      live = false;
    };
  }, []);
  return t;
}

// The one person a comment is for (Harel, 2027-01-01): yourself first, then the CAD Team, as they change the CAD.
export function ForSelect({ value, onChange, disabled, className = "" }: { value: { id: string; name: string } | null; onChange: (to: { id: string; name: string } | null) => void; disabled?: boolean; className?: string }) {
  const t = useTeam();
  const me = t?.people.find((p) => p.id === t.me);
  const rest = (t?.people ?? []).filter((p) => p.id !== t?.me);
  const groups = [
    { label: "CAD Team", list: rest.filter((p) => p.team === "cad") },
    { label: "Mentors", list: rest.filter((p) => p.team !== "cad" && p.isMentor) },
    { label: "Everyone else", list: rest.filter((p) => p.team !== "cad" && !p.isMentor) },
  ].filter((g) => g.list.length);
  const find = (id: string) => t?.people.find((p) => p.id === id) ?? (value?.id === id ? value : null);
  return (
    <select
      value={value?.id ?? ""}
      disabled={disabled}
      onChange={(e) => {
        const p = find(e.target.value);
        onChange(p ? { id: p.id, name: p.name } : null);
      }}
      aria-label="Who it's for"
      title="Who it's for. They get a notification"
      className={`max-w-full cursor-pointer truncate rounded-full border border-line bg-surface px-2 py-0.5 text-[0.6875rem] font-semibold hover:border-accent/60 disabled:opacity-60 pointer-coarse:min-h-9 ${value ? "text-fg" : "text-muted"} ${className}`}
    >
      <option value="">{value ? "For nobody" : "For…"}</option>
      {value && !t && (
        <option value={value.id}>{`For ${value.name}`}</option>
      )}
      {me && <option value={me.id}>{value?.id === me.id ? "For me" : "Me"}</option>}
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.list.map((p) => (
            <option key={p.id} value={p.id} translate={value?.id === p.id ? undefined : "no"}>
              {value?.id === p.id ? `For ${p.name}` : p.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
