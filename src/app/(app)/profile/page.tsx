import { count, desc, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { db, schema } from "@/db";
import { requireMember } from "@/lib/auth";
import { ALLOW_MORE_CALLS, PROTECTED_CALLS, YEARLY_CALLS } from "@/config/onshapeBudget";
import { PUSH_KINDS, PUSH_KIND_INFO, canPick, kindsOf } from "@/config/push";
import { vapidKeys } from "@/lib/push/vapid";
import { sharedOnshape } from "@/lib/onshape/account";
import { teamUsage } from "@/lib/onshape/client";
import { TEAMS } from "@/config/teams";
import { TeamPicker } from "@/components/teams/TeamPicker";
import { listTeamSystems } from "@/lib/teams";
import { allowMoreOnshapeCalls, disconnectOnshape, setOwnTeam, shareOnshape } from "./actions";
import { McpTokens } from "./McpTokens";
import { NameForm } from "./NameForm";
import { OnshapeCalls } from "./OnshapeCalls";
import { Notifications } from "./Notifications";
import { SignOutButton } from "@/components/SignOutButton";
import { Notice } from "@/components/ui/Notice";

export const metadata = { title: "Profile · OrbitParts" };

const MESSAGES: Record<string, string> = {
  connected: "Onshape is connected.",
  failed: "Connecting Onshape didn't work. Please try again.",
  denied: "Onshape didn't allow the connection. Check that the OrbitParts app is allowed for your Enterprise.",
  expired: "The Onshape sign-in took too long or was opened in another browser. Please try again.",
  "not-configured": "The Onshape app isn't set up on the server yet (ONSHAPE_CLIENT_ID).",
};

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<{ onshape?: string }>;
}) {
  const member = await requireMember();
  const { onshape } = await searchParams;
  const [[token], mcpTokens, h, systems, team, [devices], shared] = await Promise.all([
    db
      .select({ callsToday: schema.onshapeTokens.callsToday, callsDay: schema.onshapeTokens.callsDay })
      .from(schema.onshapeTokens)
      .where(eq(schema.onshapeTokens.memberId, member.id))
      .limit(1),
    db
      .select({
        id: schema.mcpTokens.id,
        label: schema.mcpTokens.label,
        createdAt: schema.mcpTokens.createdAt,
        lastUsedAt: schema.mcpTokens.lastUsedAt,
      })
      .from(schema.mcpTokens)
      .where(eq(schema.mcpTokens.memberId, member.id))
      .orderBy(desc(schema.mcpTokens.createdAt)),
    headers(),
    listTeamSystems(),
    teamUsage(),
    db.select({ n: count() }).from(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.memberId, member.id)),
    member.onshapeConnected ? null : sharedOnshape(),
  ]);
  const pushOptions = PUSH_KINDS.filter((k) => canPick(k, member)).map((kind) => ({ kind, ...PUSH_KIND_INFO[kind] }));
  const today = new Date().toISOString().slice(0, 10);
  const origin = `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const calls = token?.callsDay === today ? token.callsToday : 0;

  return (
    <div className="max-w-2xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <NameForm name={member.name} />
          <p className="text-sm text-muted">
            <span translate="no">{member.email}</span>
            {member.isAdmin && " · Admin"}
          </p>
        </div>
        {/* Here, not in the left panel (Harel, 2026-12-27). */}
        <SignOutButton className="btn min-h-10 active:scale-[0.98]" />
      </div>

      {member.isAdmin ? (
        <TeamPicker team={member.team} systemId={member.systemId} systems={systems} save={setOwnTeam} />
      ) : (
        <TeamBadges team={member.team} system={systems.find((s) => s.id === member.systemId) ?? null} />
      )}

      {onshape && MESSAGES[onshape] && (
        <Notice tone={onshape === "connected" ? "success" : "error"}>{MESSAGES[onshape]}</Notice>
      )}

      <Notifications options={pushOptions} chosen={kindsOf(member)} ready={!!vapidKeys()} devices={devices?.n ?? 0} />

      <section className="panel space-y-3 p-5">
        <h2 className="font-semibold">Onshape</h2>
        {/* The team shares one yearly allowance (config/onshapeBudget.ts), paced by the
            season: each day's cap is its share of what's left, and updates may go past it;
            thumbnails and previews stop first when it runs low. */}
        {team.usedUp && <Notice tone="error">Onshape says this year&rsquo;s calls are used up, so OrbitParts stopped calling it. It tries again every hour.</Notice>}
        <p className="text-sm text-fg-2">
          Team: <span className="font-mono tabular-nums">{team.today}</span> of {team.cap.toLocaleString("en-US")} Onshape calls today ·{" "}
          <span className={`font-mono tabular-nums ${team.year >= YEARLY_CALLS * 0.75 ? "font-semibold text-warn" : ""}`}>{team.year.toLocaleString("en-US")}</span> of{" "}
          {YEARLY_CALLS.toLocaleString("en-US")} this year.
        </p>
        <p className="text-xs text-muted">
          Forecast: <span className="font-mono tabular-nums">{Math.max(0, YEARLY_CALLS - team.year).toLocaleString("en-US")}</span> calls left until the year renews in {team.daysLeft} days,{" "}
          {Math.min(PROTECTED_CALLS, Math.max(0, YEARLY_CALLS - team.year)).toLocaleString("en-US")} of them kept for Update BOM and Update CAD from 1 March on. Each day&rsquo;s share follows the season,
          most of it in CAD week; quiet days raise later days&rsquo; caps. Update BOM and Update CAD may go past the day&rsquo;s share.
        </p>
        <OnshapeCalls everyone={member.isAdmin} />
        {member.isAdmin && !team.usedUp && (
          <form action={allowMoreOnshapeCalls} className="flex flex-wrap items-center gap-3">
            <button className="btn">Allow {ALLOW_MORE_CALLS} more today</button>
            <span className="text-xs text-muted">For everyone. Later days get that much less.</span>
          </form>
        )}
        {member.onshapeConnected ? (
          <>
            <p className="text-sm text-fg-2">
              Connected. Syncs you start run on your Onshape account: {calls} of the team&rsquo;s calls today.
            </p>
            {/* The Build Team has no Onshape accounts (Harel, 2026-12-29). */}
            {member.isAdmin && (
              <form action={shareOnshape.bind(null, !member.sharesOnshape)} className="flex flex-wrap items-center gap-3">
                <button className={member.sharesOnshape ? "btn" : "btn-primary"}>{member.sharesOnshape ? "Stop sharing my account" : "Let members without Onshape use mine"}</button>
                <span className="text-xs text-muted">
                  {member.sharesOnshape
                    ? "Members without Onshape use your account for files, 3D shapes, drawings and batch layouts."
                    : "For files, 3D shapes, drawings and batch layouts. Layouts they make in Onshape show your name."}
                </span>
              </form>
            )}
            <p className="text-sm text-fg-2">
              CADing on a PC?{" "}
              <a href="/extension" className="font-semibold text-accent hover:underline">
                Get the extension for Onshape
              </a>
              : OrbitParts on the model itself.
            </p>
            <form action={disconnectOnshape}>
              <button className="btn">Disconnect</button>
            </form>
          </>
        ) : (
          <>
            {shared && (
              <p className="text-sm text-fg-2">
                Files, 3D shapes, drawings and batch layouts already work for you, through the team&rsquo;s shared account.
              </p>
            )}
            <p className="text-sm text-fg-2">
              Connect your own Onshape account once to update BOMs from Onshape. The calls come out of the one allowance the team shares.
            </p>
            <a href="/api/onshape/connect" className="btn-primary">
              Connect Onshape
            </a>
          </>
        )}
      </section>

      <section className="panel space-y-3 p-5">
        <h2 className="font-semibold">Use OrbitParts from Claude</h2>
        <p className="text-sm text-fg-2">
          Add OrbitParts to your own Claude as a connector, then change the BOM with prompts like &ldquo;Set CNC as
          Process 1 for every 5mm aluminum plate in Drivetrain&rdquo;. Claude shows you every change before it applies
          it, and each change can be undone.
        </p>
        <McpTokens tokens={mcpTokens} origin={origin} />
      </section>
    </div>
  );
}

// Non-admins see their team read-only; an admin sets it on /members.
function TeamBadges({ team, system }: { team: string | null; system: { name: string; robotName: string } | null }) {
  const label = TEAMS.find((t) => t.id === team)?.label ?? "Unassigned";
  return (
    <section className="panel flex flex-wrap items-center gap-2 p-4 text-sm">
      <span className="text-muted">Team</span>
      <span className={`rounded-full border px-2.5 py-0.5 font-medium ${team ? "border-sky-400/40 bg-sky-500/10 text-accent" : "border-line text-fg-2"}`}>
        {label}
      </span>
      {team === "cad" && system && (
        <span className="rounded-full border border-line px-2.5 py-0.5 text-fg-2">
          <span translate="no">{system.robotName} · {system.name}</span>
        </span>
      )}
      <span className="w-full text-xs text-muted">An admin sets your team on the Members page.</span>
    </section>
  );
}
