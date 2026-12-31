// Who else is on a robot's CAD page, and the presenter's view to follow (Wave 4, Harel 2026-12-31).
// Kept in the server's memory only (no table): a page says it's there every few seconds and is
// forgotten a little after it stops. The rules are pure; `presenceBoard` is the one per process.
import { processState } from "@/lib/processState";

export const GONE_MS = 20_000; // not heard from for this long: off the page
const VIEW_MAX = 8_000; // an encoded view is well under 1 kB; a few hundred hidden parts at most

export type Here = { id: string; name: string; avatar: string | null; at: number; presenting: boolean };
// The presenter's newest view: `seq` goes up with each one, so a follower applies each once.
export type Lead = { id: string; view: string; kind: string; seq: number; at: number };
type Room = { here: Map<string, Here>; lead: Lead | null };
export type Board = Map<string, Room>;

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
    if (room.lead && !room.here.get(room.lead.id)?.presenting) room.lead = null;
    if (!room.here.size) board.delete(robotId);
  }
}

// A page saying it's there (and whether its member is presenting). Its view, when it sent one, is the
// one others follow.
export function beHere(board: Board, robotId: string, me: Omit<Here, "at">, now: number, view?: { view: string; kind: string }) {
  sweep(board, now);
  const room = roomOf(board, robotId);
  room.here.set(me.id, { ...me, at: now });
  if (!me.presenting) {
    if (room.lead?.id === me.id) room.lead = null;
    return;
  }
  if (view && view.view.length <= VIEW_MAX && (room.lead?.id !== me.id || room.lead.view !== view.view || room.lead.kind !== view.kind))
    room.lead = { id: me.id, view: view.view, kind: view.kind, seq: (room.lead?.seq ?? 0) + 1, at: now };
}

// What a member's page shows: the others there (presenters first, then by name) and the view to follow.
export function seen(board: Board, robotId: string, myId: string, now: number): { others: Omit<Here, "at">[]; lead: (Lead & { name: string }) | null } {
  sweep(board, now);
  const room = board.get(robotId);
  if (!room) return { others: [], lead: null };
  const others = [...room.here.values()]
    .filter((h) => h.id !== myId)
    .sort((a, b) => Number(b.presenting) - Number(a.presenting) || a.name.localeCompare(b.name))
    .map(({ id, name, avatar, presenting }) => ({ id, name, avatar, presenting }));
  const lead = room.lead && room.lead.id !== myId ? { ...room.lead, name: room.here.get(room.lead.id)?.name ?? "Someone" } : null;
  return { others, lead };
}
