import { shortDay } from "@/lib/dates";
import { Avatar } from "@/components/ui/Avatar";
import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireMember } from "@/lib/auth";
import {
  approveProjectAccess,
  approveRequest,
  createInvite,
  denyRequest,
  endProjectAccess,
  revokeClaudeLink,
  revokeInvite,
  signOutAllPanels,
} from "./actions";
import { memberStats } from "@/lib/data/memberStats";
import { listAccess } from "@/lib/projectAccess";
import { listTeamSystems } from "@/lib/teams";
import { ApproveAll } from "./ApproveAll";
import { ClaudeLinks } from "./ClaudeLinks";
import { CopyLink } from "./CopyLink";
import { MembersView, type Person } from "./MembersView";
import { SignOutPanels } from "./SignOutPanels";
import { WaitingCount } from "./WaitingCount";

export const metadata = { title: "Members · OrbitParts" };

export default async function MembersPage() {
  const me = await requireMember();
  const [members, systems] = await Promise.all([
    db.select().from(schema.members).orderBy(asc(schema.members.name)),
    listTeamSystems(),
  ]);
  const systemName = new Map(systems.map((s) => [s.id, s.name]));

  const [invites, requests, access, links] = me.isAdmin
    ? await Promise.all([
        db
          .select()
          .from(schema.invites)
          .where(and(isNull(schema.invites.usedAt), gt(schema.invites.expiresAt, new Date())))
          .orderBy(desc(schema.invites.createdAt)),
        db
          .select()
          .from(schema.joinRequests)
          .where(eq(schema.joinRequests.status, "pending"))
          .orderBy(asc(schema.joinRequests.createdAt)),
        listAccess(),
        db
          .select({ id: schema.mcpTokens.id, memberId: schema.mcpTokens.memberId, label: schema.mcpTokens.label, lastUsedAt: schema.mcpTokens.lastUsedAt })
          .from(schema.mcpTokens)
          .orderBy(sql`${schema.mcpTokens.lastUsedAt} desc nulls last`),
      ])
    : [[], [], [], []];
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const asked = access.filter((a) => !a.granted);
  // What each did: admins and mentors see everyone's, a member their own.
  const stats = await memberStats(members, me.isAdmin || me.isMentor ? undefined : me.id);
  const people: Person[] = members.map((m) => ({
    id: m.id,
    name: m.name,
    // Emails are for admins only (audit, 2026-11-20).
    email: me.isAdmin ? m.email : null,
    picture: m.avatarUrl,
    hasPhoto: !!m.photoKey,
    team: m.team,
    systemId: m.systemId,
    systemName: (m.systemId && systemName.get(m.systemId)) || null,
    machines: m.machines,
    isAdmin: m.isAdmin,
    isMentor: m.isMentor,
    projects: access.filter((a) => a.granted && a.memberId === m.id).map((a) => ({ id: a.robotId, name: a.robotName })),
    stats: stats.get(m.id) ?? null,
  }));

  return (
    <div className="max-w-3xl space-y-8">
      <h1 className="display text-3xl text-accent">Members</h1>
      {me.isAdmin && <WaitingCount n={requests.length + asked.length} />}

      {me.isAdmin && requests.length > 0 && (
        <section>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h2 className="font-medium">Join requests</h2>
            {requests.length > 1 && <ApproveAll people={requests.map((r) => ({ id: r.userId, name: r.name }))} />}
          </div>
          <ul className="panel divide-y divide-line">
            {requests.map((r) => (
              <li key={r.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                {/* On a phone the name has its own line above the three buttons. */}
                <Avatar name={r.name} src={r.avatarUrl} size={32} />
                <div className="min-w-0 flex-1 basis-full sm:basis-0">
                  <div dir="auto" translate="no" className="truncate font-medium">{r.name}</div>
                  <div translate="no" dir="auto" className="truncate text-sm text-muted">{r.email}</div>
                </div>
                <form action={approveRequest.bind(null, r.userId, "build")}>
                  <button className="btn">Approve as Build</button>
                </form>
                <form action={approveRequest.bind(null, r.userId, "cad")}>
                  <button className="btn">Approve as CAD</button>
                </form>
                <form action={denyRequest.bind(null, r.userId)}>
                  <button className="btn">Deny</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      {asked.length > 0 && (
        <section>
          <h2 className="mb-2 font-medium">Project requests</h2>
          <ul className="panel divide-y divide-line">
            {asked.map((a) => (
              <li key={`${a.memberId}|${a.robotId}`} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 max-sm:basis-full">
                  <div dir="auto" translate="no" className="truncate font-medium">{memberName.get(a.memberId)}</div>
                  <div translate="no" dir="auto" className="truncate text-sm text-muted">{a.robotName}</div>
                </div>
                <form action={approveProjectAccess.bind(null, a.memberId, a.robotId)}>
                  <button className="btn">Approve</button>
                </form>
                <form
                  action={async () => {
                    "use server";
                    await endProjectAccess(a.memberId, a.robotId);
                  }}
                >
                  <button className="btn">Deny</button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      )}

      <MembersView
        people={people}
        me={me.id}
        admin={me.isAdmin}
        systems={me.isAdmin ? systems : []}
        invites={
          me.isAdmin && (
            <section>
              <div className="mb-2 flex items-center justify-between">
                <h2 className="font-medium">Invite links</h2>
                <form action={createInvite}>
                  <button className="btn">New invite link</button>
                </form>
              </div>
              <p className="mb-2 text-sm text-muted">
                Each link works once and expires after 7 days.
              </p>
              {invites.length === 0 ? (
                <p className="text-sm text-subtle">No open invite links.</p>
              ) : (
                <ul className="panel divide-y divide-line">
                  {invites.map((i) => (
                    <li key={i.token} className="flex items-center gap-3 px-4 py-3">
                      <code className="min-w-0 flex-1 truncate text-sm text-fg-2">
                        /invite/{i.token}
                      </code>
                      <span className="text-xs text-muted">
                        expires {shortDay(i.expiresAt)}
                      </span>
                      <CopyLink path={`/invite/${i.token}`} />
                      <form action={revokeInvite.bind(null, i.token)}>
                        <button className="text-sm text-bad">Revoke</button>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )
        }
        access={
          me.isAdmin && (
            <div className="space-y-8">
              {links.length > 0 && (
                <section>
                  <h2 className="mb-2 font-medium">Claude links</h2>
                  <p className="mb-2 text-sm text-muted">Each link lets Claude work in OrbitParts as its member, for whoever has it. Revoke one that was shared or lost.</p>
                  <ClaudeLinks
                    links={links.map((l) => ({ id: l.id, member: memberName.get(l.memberId) ?? "", label: l.label, lastUsedAt: l.lastUsedAt?.toISOString() ?? null }))}
                    revoke={revokeClaudeLink}
                  />
                </section>
              )}
              <section>
                <h2 className="mb-2 font-medium">Onshape panels</h2>
                <p className="mb-2 text-sm text-muted">
                  Each member signs in to the OrbitParts panel inside Onshape on its own. Signing them all out makes everyone sign in there again, for a shared PC left signed in or a lost laptop.
                </p>
                <SignOutPanels action={signOutAllPanels} />
              </section>
            </div>
          )
        }
      />
    </div>
  );
}
