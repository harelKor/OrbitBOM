import "server-only";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { hashPanelCode, normalizeUserCode, PANEL_CODE_LIFETIME_MS } from "@/lib/panelSession";

const { members, panelLogins } = schema;

// The Onshape panel's device-code sign-in and its sign-outs (plan/panel-signin.md).

const fresh = () => gt(panelLogins.createdAt, new Date(Date.now() - PANEL_CODE_LIFETIME_MS));

// Wrong codes typed on /onshape/connect, per member, so the short code can't be guessed (kept in
// this one server process).
const TRIES = 10;
const tried = new Map<string, number[]>();

function outOfTries(memberId: string) {
  const since = Date.now() - PANEL_CODE_LIFETIME_MS;
  const times = (tried.get(memberId) ?? []).filter((t) => t > since);
  tried.set(memberId, times);
  return times.length >= TRIES;
}

export type ApproveResult = "approved" | "wrong" | "too-many";

// The signed-in member typed `typed` on /onshape/connect: the waiting login with that code becomes
// theirs. Only a code the panel is showing right now matches, and only once.
export async function approvePanelCode(memberId: string, typed: string): Promise<ApproveResult> {
  if (outOfTries(memberId)) return "too-many";
  const code = normalizeUserCode(typed);
  const [row] = code
    ? await db
        .update(panelLogins)
        .set({ memberId })
        .where(and(eq(panelLogins.userCode, code), isNull(panelLogins.memberId), fresh()))
        .returning({ codeHash: panelLogins.codeHash })
    : [];
  if (row) return "approved";
  tried.get(memberId)!.push(Date.now());
  return "wrong";
}

export type ClaimResult = { state: "expired" | "waiting" } | { state: "signed-in"; memberId: string; epoch: number };

// The panel's poll: its secret token's login, once approved, is used up and turned into a session
// at the member's current epoch.
export async function claimPanelLogin(token: string): Promise<ClaimResult> {
  if (!token) return { state: "expired" };
  const mine = and(eq(panelLogins.codeHash, hashPanelCode(token)), fresh());
  const [login] = await db.select({ memberId: panelLogins.memberId }).from(panelLogins).where(mine).limit(1);
  if (!login) return { state: "expired" };
  if (!login.memberId) return { state: "waiting" };
  const [claimed] = await db.delete(panelLogins).where(mine).returning({ memberId: panelLogins.memberId });
  if (!claimed?.memberId) return { state: "expired" };
  const [member] = await db.select({ epoch: members.panelEpoch }).from(members).where(eq(members.id, claimed.memberId));
  if (!member) return { state: "expired" };
  return { state: "signed-in", memberId: claimed.memberId, epoch: member.epoch };
}

// Signs out every Onshape panel of one member, or of every member (an admin on Members).
export async function signOutPanels(memberId: string | "all") {
  const bump = { panelEpoch: sql`${members.panelEpoch} + 1` };
  if (memberId === "all") await db.update(members).set(bump);
  else await db.update(members).set(bump).where(eq(members.id, memberId));
}
