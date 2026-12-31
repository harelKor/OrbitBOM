// Who else is on a robot's CAD page, and the presenter's view to follow (Wave 4, Harel 2026-12-31).
// Kept in the server's memory only (no table): a page says it's there every few seconds and is
// forgotten a little after it stops. The rules are pure; `presenceBoard` is the one per process.
import { MAX_VIEW_TEXT } from "@/components/viewer/viewState";
import { processState } from "@/lib/processState";

export const GONE_MS = 20_000; // not heard from for this long: off the page

// One open page. A member may have the CAD page on two devices: `tab` tells them apart, so a page that
// only looks on doesn't end the presentation running on the other (Harel, 2026-12-31).
export type Here = { id: string; tab: string; name: string; avatar: string | null; at: number; presenting: boolean };
// The presenter's newest view: `seq` goes up with each one, so a follower applies each once. It starts
// from the clock, so it also goes up when the room was forgotten or the server started again.
export type Lead = { id: string; tab: string; view: string; kind: string; seq: number; at: number };
type Room = { here: Map<string, Here>; lead: Lead | null }; // `here` by page (pageKey)
export type Board = Map<string, Room>;

const pageKey = (p: { id: string; tab: string }) => `${p.id}|${p.tab}`;

export const presenceBoard = () => processState<Board>("cad-presence", () => new Map());

const roomOf = (board: Board, robotId: string) => {
  let room = board.get(robotId);
  if (!room) board.set(robotId, (room = { here: new Map(), lead: null }));
  return room;
};

// Drops those gone quiet, a presenter's view with them, and rooms left empty.
export function sweep(board: Board, now: number) {
  for (const [robotId, room] of board) {
    for (const [id, h] of room.here) if (now - h.at > GONE_MS) room.here.delete(id);
    if (room.lead && !room.here.get(pageKey(room.lead))?.presenting) room.lead = null;
    if (!room.here.size) board.delete(robotId);
  }
}

// A page saying it's there (and whether it is presenting). Its view, when it sent one, is the one
// others follow; only the page that sent it takes it back.
export function beHere(board: Board, robotId: string, me: Omit<Here, "at">, now: number, view?: { view: string; kind: string }) {
  sweep(board, now);
  const room = roomOf(board, robotId);
  room.here.set(pageKey(me), { ...me, at: now });
  const mine = room.lead?.id === me.id && room.lead.tab === me.tab;
  if (!me.presenting) {
    if (mine) room.lead = null;
    return;
  }
  if (view && view.view.length <= MAX_VIEW_TEXT && (!mine || room.lead?.view !== view.view || room.lead.kind !== view.kind))
    room.lead = { id: me.id, tab: me.tab, view: view.view, kind: view.kind, seq: Math.max((room.lead?.seq ?? 0) + 1, now), at: now };
}

export type Seen = {
  others: Omit<Here, "at" | "tab">[];
  lead: { id: string; name: string; kind: string; seq: number; view?: string } | null; // someone else's
  led: boolean; // someone's view is there to follow, mine too: a presenter sends its own again when not
};

// What a member's page shows: the others there, each once however many pages they have open (presenters
// first, then by name), and the view to follow. A view can be 50 kB with many parts hidden and a whole
// team follows, so it's left out for a page that has it (`have`, its seq) or doesn't follow ("-").
export function seen(board: Board, robotId: string, myId: string, now: number, have: number | "-" | null = null): Seen {
  sweep(board, now);
  const room = board.get(robotId);
  if (!room) return { others: [], lead: null, led: false };
  const people = new Map<string, Here>();
  for (const h of room.here.values()) if (h.id !== myId && (h.presenting || !people.has(h.id))) people.set(h.id, h);
  const others = [...people.values()]
    .sort((a, b) => Number(b.presenting) - Number(a.presenting) || a.name.localeCompare(b.name))
    .map(({ id, name, avatar, presenting }) => ({ id, name, avatar, presenting }));
  if (!room.lead || room.lead.id === myId) return { others, lead: null, led: !!room.lead };
  const { id, kind, seq, view } = room.lead;
  return { others, lead: { id, kind, seq, name: people.get(id)?.name ?? "Someone", ...(have === "-" || have === seq ? {} : { view }) }, led: true };
}
