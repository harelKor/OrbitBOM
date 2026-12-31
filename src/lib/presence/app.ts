// Who is in the app right now, tab by tab, for the owner's Activity page and Follow (Harel,
// 2026-12-31). Kept in the server's memory only: each open tab says where it is every 15 s while it
// is on screen (src/components/shell/AppPresence.tsx). The rules here are pure; `appBoard` is the
// one per process (processState). A restart forgets it, and the next beats fill it again.
import { processState } from "@/lib/processState";

import { BEAT_MS, FOLLOWED_BEAT_MS } from "./beats";
export { BEAT_MS, FOLLOWED_BEAT_MS };
export const AWAY_MS = 45_000; // a tab on screen that stopped beating is gone after this
export const HIDDEN_MS = 10 * 60_000; // a tab in the background stays listed (faded) this long
export const FOLLOW_HOLD_MS = 8_000; // a follow lasts this long after the follower last asked
const MAX_VIEW = 8_000;

export type Device = "phone" | "pc";
export type Tab = {
  tab: string;
  memberId: string;
  name: string;
  avatar: string | null;
  device: Device;
  path: string; // pathname + search
  since: number; // on this path since
  openedAt: number; // the tab's first beat
  at: number; // last beat
  hidden: boolean;
  part: string | null; // the part window open on top
  view: string | null; // the 3D view, only sent while followed
  seq: number; // goes up when path, part or view changes, so a follower applies each once
  followedUntil: number;
  visitId: string | null; // its member_visits row
  visitSavedAt: number;
};
export type AppBoard = Map<string, Tab>;
export const appBoard = () => processState<AppBoard>("app-presence", () => new Map());

export type Beat = { tab: string; path: string; hidden?: boolean; part?: string | null; view?: string | null; gone?: boolean };
export type Who = { memberId: string; name: string; avatar: string | null; device: Device };

export const deviceOf = (userAgent: string | null): Device => (/Mobi|Android|iPhone|iPad/i.test(userAgent ?? "") ? "phone" : "pc");
const pathOnly = (path: string) => path.split(/[?#]/)[0] || "/";

// A beat's fields checked; null when it isn't one.
export function readBeat(body: unknown): Beat | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (typeof b.tab !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(b.tab)) return null;
  if (typeof b.path !== "string" || !b.path.startsWith("/") || b.path.length > 600) return null;
  const part = typeof b.part === "string" && /^[0-9a-f-]{36}$/i.test(b.part) ? b.part : null;
  const view = typeof b.view === "string" && b.view.length <= MAX_VIEW && /^[A-Za-z0-9_-]+$/.test(b.view) ? b.view : null;
  return { tab: b.tab, path: b.path, hidden: b.hidden === true, part, view, gone: b.gone === true };
}

// One beat in. Says whether a new visit starts (a new tab, or another page) and whether the owner
// is following this tab now (so it beats faster and sends its view).
export function beat(board: AppBoard, who: Who, b: Beat, now: number): { newVisit: boolean; opened: boolean; followed: boolean; tab: Tab | null } {
  const old = board.get(b.tab);
  if (old && old.memberId !== who.memberId) return { newVisit: false, opened: false, followed: false, tab: null }; // someone else's tab id
  if (b.gone) {
    board.delete(b.tab);
    return { newVisit: false, opened: false, followed: false, tab: old ?? null };
  }
  const moved = !old || pathOnly(old.path) !== pathOnly(b.path);
  const changed = !old || old.path !== b.path || old.part !== (b.part ?? null) || (b.view != null && old.view !== b.view);
  const tab: Tab = {
    tab: b.tab,
    memberId: who.memberId,
    name: who.name,
    avatar: who.avatar,
    device: who.device,
    path: b.path,
    since: moved ? now : old!.since,
    openedAt: old?.openedAt ?? now,
    at: now,
    hidden: !!b.hidden,
    part: b.part ?? null,
    view: b.view ?? old?.view ?? null,
    seq: (old?.seq ?? 0) + (changed ? 1 : 0),
    followedUntil: old?.followedUntil ?? 0,
    visitId: moved ? null : (old?.visitId ?? null),
    visitSavedAt: moved ? 0 : (old?.visitSavedAt ?? 0),
  };
  board.set(b.tab, tab);
  return { newVisit: moved, opened: !old, followed: tab.followedUntil > now, tab };
}

// Drops tabs gone quiet.
export function sweepTabs(board: AppBoard, now: number) {
  for (const [id, t] of board) if (now - t.at > (t.hidden ? HIDDEN_MS : AWAY_MS)) board.delete(id);
}

export type NowTab = Pick<Tab, "tab" | "memberId" | "name" | "avatar" | "device" | "path" | "since" | "openedAt" | "at" | "hidden">;

// Everyone in the app now but the owner, newest beat first.
export function inAppNow(board: AppBoard, ownerId: string, now: number): NowTab[] {
  sweepTabs(board, now);
  return [...board.values()]
    .filter((t) => t.memberId !== ownerId)
    .sort((a, b) => Number(a.hidden) - Number(b.hidden) || b.at - a.at)
    .map(({ tab, memberId, name, avatar, device, path, since, openedAt, at, hidden }) => ({ tab, memberId, name, avatar, device, path, since, openedAt, at, hidden }));
}

export type Followed = { tab: string; name: string; path: string; part: string | null; view: string | null; seq: number; hidden: boolean; at: number };

// The owner asks where a tab is: that keeps the follow on for FOLLOW_HOLD_MS. Null: the tab is gone.
export function follow(board: AppBoard, tabId: string, now: number): Followed | null {
  sweepTabs(board, now);
  const t = board.get(tabId);
  if (!t) return null;
  t.followedUntil = now + FOLLOW_HOLD_MS;
  return { tab: t.tab, name: t.name, path: t.path, part: t.part, view: t.view, seq: t.seq, hidden: t.hidden, at: t.at };
}
