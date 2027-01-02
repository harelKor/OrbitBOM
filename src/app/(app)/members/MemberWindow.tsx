"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Dialog } from "@/components/Dialog";
import { type TeamSystemOption } from "@/components/teams/SystemSelect";
import { Avatar } from "@/components/ui/Avatar";
import { toast } from "@/components/ui/Toaster";
import { safeAction } from "@/lib/safeAction";
import { removeMember, setAdmin, setMentor } from "./actions";
import { MemberStats } from "./MemberStats";
import { MemberTeam } from "./MemberTeam";
import type { Person } from "./MembersView";
import { ProjectTag } from "./ProjectTag";
import { RemoveMember } from "./RemoveMember";
import { removeMemberPhoto, setMemberPhoto } from "./photo-actions";
import { squarePhoto } from "./squarePhoto";

// One member (Harel, 2027-01-02): what they did, and for admins everything that was a button on their line of
// the list: picture, team, machines, mentor, admin, projects, Remove.
export function MemberWindow({ person: p, admin, me, systems, onClose }: { person: Person; admin: boolean; me: boolean; systems: TeamSystemOption[]; onClose: () => void }) {
  return (
    <Dialog
      open
      sheet
      onClose={onClose}
      title={
        <span className="flex items-center gap-2.5">
          <Avatar name={p.name} src={p.picture} size={36} />
          <bdi translate="no" className="min-w-0 wrap-anywhere">{p.name}</bdi>
        </span>
      }
    >
      <div className="space-y-5">
        {p.stats && <MemberStats stats={p.stats} team={p.team} />}
        {admin && (
          <div className="space-y-4 border-t border-line pt-4">
            {p.email && <div translate="no" dir="ltr" className="truncate text-sm text-muted">{p.email}</div>}
            <Picture person={p} />
            <MemberTeam memberId={p.id} team={p.team} systemId={p.systemId} systems={systems} machines={p.machines} />
            <Switch label="Mentor" text="Approves or rejects CAD comments that were ticked off." on={p.isMentor} save={(on) => setMentor(p.id, on)} />
            {!me && <Switch label="Admin" text="Edit mode, Settings, deletes, and this page." on={p.isAdmin} save={(on) => setAdmin(p.id, on)} />}
            {p.projects.length > 0 && (
              <div>
                <div className="mb-1.5 text-sm font-medium">Projects opened for them</div>
                <div className="flex flex-wrap gap-1.5">
                  {p.projects.map((a) => (
                    <ProjectTag key={a.id} memberId={p.id} robotId={a.id} name={a.name} />
                  ))}
                </div>
              </div>
            )}
            {!me && (
              <div className="border-t border-line pt-4">
                <RemoveMember
                  name={p.name}
                  action={async () => {
                    const r = await safeAction(async (): Promise<{ error?: string }> => { await removeMember(p.id); return {}; });
                    if (r.error) toast(r.error, true);
                    else onClose();
                  }}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function Switch({ label, text, on, save }: { label: string; text: string; on: boolean; save: (on: boolean) => Promise<void> }) {
  const [now, setNow] = useState(on);
  const [pending, start] = useTransition();
  return (
    <label className="flex cursor-pointer items-center gap-3 pointer-coarse:min-h-9">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted">{text}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        className="h-5 w-5 shrink-0 accent-accent"
        checked={now}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.checked;
          setNow(next);
          start(async () => {
            const r = await safeAction(async (): Promise<{ error?: string }> => { await save(next); return {}; });
            if (!r.error) return;
            setNow(!next);
            toast(r.error, true);
          });
        }}
      />
    </label>
  );
}

function Picture({ person }: { person: Person }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn" disabled={pending} onClick={() => input.current?.click()}>
        {pending ? "Saving…" : "Choose picture"}
      </button>
      {person.hasPhoto && (
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await safeAction(() => removeMemberPhoto(person.id));
              if (r.error) toast(r.error, true);
            })
          }
        >
          Remove picture
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          start(async () => {
            const jpeg = await squarePhoto(file).catch((err: Error) => {
              toast(err.message, true);
              return null;
            });
            if (!jpeg) return;
            const r = await safeAction(() => setMemberPhoto(person.id, jpeg));
            if (r.error) toast(r.error, true);
            else router.refresh();
          });
        }}
      />
    </div>
  );
}
