"use client";

import { useState } from "react";
import type { TeamSystemOption } from "@/components/teams/SystemSelect";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Chip } from "@/components/ui/Chip";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { getMachine } from "@/config/machines";
import { TEAMS, type Team } from "@/config/teams";
import type { MemberStats } from "@/lib/members/stats";
import { AddPictures } from "./AddPictures";
import { MemberWindow } from "./MemberWindow";

export type Person = {
  id: string;
  name: string;
  email: string | null; // admins only
  picture: string | null;
  hasPhoto: boolean;
  team: Team | null;
  systemId: string | null;
  systemName: string | null;
  machines: string[];
  isAdmin: boolean;
  isMentor: boolean;
  projects: { id: string; name: string }[];
  stats: MemberStats | null; // null: not for this viewer
};

type Tab = "team" | "invites" | "access";
type Show = "all" | Team | "mentors" | "none";

// The Members page (Harel, 2027-01-02: "messy, a lot of buttons and hard to manage"): one short line a member,
// everything about one of them in their window, and invites and links on tabs of their own.
export function MembersView({ people, me, admin, systems, invites, access }: { people: Person[]; me: string; admin: boolean; systems: TeamSystemOption[]; invites: React.ReactNode; access: React.ReactNode }) {
  const [tab, setTab] = useState<Tab>("team");
  const [show, setShow] = useState<Show>("all");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const open = people.find((p) => p.id === openId);

  const inShow = (p: Person, s: Show) => (s === "all" ? true : s === "mentors" ? p.isMentor : s === "none" ? !p.team && !p.isMentor : p.team === s);
  const shows: { id: Show; label: string }[] = [
    { id: "all", label: "All" },
    ...TEAMS.map((t) => ({ id: t.id as Show, label: t.label })),
    { id: "mentors", label: "Mentors" },
    { id: "none", label: "No team" },
  ];
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const textOf = (p: Person) =>
    [p.name, p.email, TEAMS.find((t) => t.id === p.team)?.label, p.systemName, ...p.machines.map((m) => getMachine(m)?.name), p.isAdmin && "admin", p.isMentor && "mentor"].filter(Boolean).join(" ").toLowerCase();
  const rows = people.filter((p) => inShow(p, show) && words.every((w) => textOf(p).includes(w)));

  return (
    <div className="space-y-4">
      {admin && (
        <div className="max-w-sm">
          <Segmented
            label="Members"
            value={tab}
            onChange={setTab}
            options={[
              { value: "team", label: "Team" },
              { value: "invites", label: "Invites" },
              { value: "access", label: "Links" },
            ]}
          />
        </div>
      )}
      {tab === "invites" && invites}
      {tab === "access" && access}
      {tab === "team" && (
        <section>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <label className="flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg border border-line-strong bg-raised px-3 focus-within:border-sky-400">
              <Icon name="search" className="h-4 w-4 shrink-0 text-subtle" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQ("")}
                placeholder="Search members"
                aria-label="Search members"
                className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-subtle"
              />
            </label>
            {admin && <AddPictures members={people.map((p) => ({ id: p.id, name: p.name }))} />}
          </div>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {shows
              .map((s) => ({ ...s, n: people.filter((p) => inShow(p, s.id)).length }))
              .filter((s) => s.n > 0)
              .map((s) => (
                <Chip key={s.id} on={show === s.id} onClick={() => setShow(s.id)}>
                  <span>{s.label}</span>
                  <span className="tabular-nums opacity-70">{s.n}</span>
                </Chip>
              ))}
          </div>
          {rows.length === 0 ? (
            <p className="panel px-4 py-3 text-sm text-subtle">{q.trim() ? <>No members match &ldquo;{q.trim()}&rdquo;.</> : "Nobody here."}</p>
          ) : (
            <ul className="panel divide-y divide-line overflow-hidden">
              {rows.map((p) => (
                <li key={p.id}>
                  <MemberLine p={p} onOpen={admin || p.stats ? () => setOpenId(p.id) : undefined} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {open && <MemberWindow key={open.id} person={open} admin={admin} me={open.id === me} systems={systems} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function MemberLine({ p, onOpen }: { p: Person; onOpen?: () => void }) {
  const team = TEAMS.find((t) => t.id === p.team)?.label;
  const detail = p.team === "cad" ? p.systemName : p.machines.map((m) => getMachine(m)?.name).filter(Boolean).join(", ");
  const n = !p.stats ? 0 : p.team === "cad" ? p.stats.released : p.stats.made;
  const line = (
    <>
      <Avatar name={p.name} src={p.picture} size={36} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <bdi translate="no" className="min-w-0 truncate font-medium">{p.name}</bdi>
          {p.isAdmin && <Badge tone="accent" size="xs">Admin</Badge>}
          {p.isMentor && <Badge tone="info" size="xs">Mentor</Badge>}
        </span>
        {(team || detail) && (
          <span className="block truncate text-sm text-muted">
            {team && <span>{team}</span>}
            {team && detail && " · "}
            {detail && <span translate="no">{detail}</span>}
          </span>
        )}
      </span>
      {n > 0 && (
        <span className="shrink-0 text-end leading-tight">
          <span className="block font-semibold tabular-nums">{n}</span>
          <span className="block text-[0.6875rem] text-muted">{p.team === "cad" ? "released" : "made"}</span>
        </span>
      )}
      {onOpen && <Icon name="chevron" className="h-4 w-4 shrink-0 text-subtle" />}
    </>
  );
  const box = "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-start";
  return onOpen ? (
    <button type="button" onClick={onOpen} className={`${box} press hover:bg-raised`}>
      {line}
    </button>
  ) : (
    <div className={box}>{line}</div>
  );
}
