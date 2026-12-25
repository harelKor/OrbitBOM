import "server-only";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { TEAM_TOOLS } from "@/config/pitTools";
import { deleteToTrash } from "@/lib/trash";
import type { PastedLine } from "./paste";
import type { PitList, PitTick, Stage } from "./stages";

// The Pit page's saves (plan/pit-page.md, Harel 2026-12-24). Every one takes the event's row first, so
// closing an event and a tick arriving at the same moment can't cross. The actions check the role.

const { pitEvents, pitLines, pitTicks, parts, systems, members } = schema;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Event = typeof pitEvents.$inferSelect;
type Line = typeof pitLines.$inferSelect;

// Shown to the member as it is.
export class PitError extends Error {}

// A line: its own row, or the spare of a BOM part that may have no row yet.
export type LineRef = { id: string } | { partId: string };
export type EventFields = { name: string; startsOn: string | null; robotId: string | null };
export type LineFields = { section: string | null; name: string; amount: string | null; box: string | null; itemId: string | null };

async function openEvent(tx: Tx, eventId: string): Promise<Event> {
  const [event] = await tx.select().from(pitEvents).where(eq(pitEvents.id, eventId)).for("share");
  if (!event) throw new PitError("That event was deleted.");
  if (event.closedAt) throw new PitError("This event is closed. An admin can open it again.");
  return event;
}

const nextPosition = async (tx: Tx, eventId: string) => {
  const [row] = await tx.select({ max: sql<number>`coalesce(max(${pitLines.position}), -1)::int` }).from(pitLines).where(eq(pitLines.eventId, eventId));
  return row.max + 1;
};

async function lineOf(tx: Tx, event: Event, ref: LineRef, memberId: string): Promise<Line> {
  if ("id" in ref) {
    const [line] = await tx.select().from(pitLines).where(and(eq(pitLines.id, ref.id), eq(pitLines.eventId, event.id))).for("update");
    if (!line) throw new PitError("That line was deleted.");
    return line;
  }
  const [part] = await tx
    .select({ name: sql<string>`coalesce(${parts.displayName}, ${parts.onshapeName}, 'Unnamed part')`, robotId: sql<string | null>`coalesce(${systems.robotId}, ${parts.robotId})` })
    .from(parts)
    .leftJoin(systems, eq(systems.id, parts.systemId))
    .where(eq(parts.id, ref.partId));
  if (!part) throw new PitError("That part was deleted.");
  if (!event.robotId || part.robotId !== event.robotId) throw new PitError("That part isn't on this event's robot.");
  // Two phones touching a new spare at once make one row.
  await tx
    .insert(pitLines)
    .values({ eventId: event.id, list: "spares", name: part.name, partId: ref.partId, position: await nextPosition(tx, event.id), createdBy: memberId })
    .onConflictDoNothing({ target: [pitLines.eventId, pitLines.partId] });
  const [line] = await tx.select().from(pitLines).where(and(eq(pitLines.eventId, event.id), eq(pitLines.partId, ref.partId))).for("update");
  return line;
}

const insertTeamTools = (tx: Tx, eventId: string, from: number, memberId: string) =>
  tx.insert(pitLines).values(TEAM_TOOLS.map((t, i) => ({ ...t, eventId, list: "tools" as const, position: from + i, createdBy: memberId })));

// A new event starts with the last one's lines (`copyFrom`), without its ticks and photos. BOM
// spares show by themselves; one that had a box keeps it when the same robot goes. "team" starts it
// with the team's tool list (config/pitTools.ts).
export async function startEvent(fields: EventFields, copyFrom: string | "team" | null, memberId: string): Promise<string> {
  return db.transaction(async (tx) => {
    const [event] = await tx.insert(pitEvents).values({ ...fields, createdBy: memberId }).returning();
    if (!copyFrom) return event.id;
    if (copyFrom === "team") {
      await insertTeamTools(tx, event.id, 0, memberId);
      return event.id;
    }
    const [from] = await tx.select().from(pitEvents).where(eq(pitEvents.id, copyFrom));
    if (!from) throw new PitError("The event to copy was deleted.");
    const lines = (await tx.select().from(pitLines).where(eq(pitLines.eventId, copyFrom)).orderBy(asc(pitLines.position), asc(pitLines.createdAt))).filter((l) => !l.partId || (l.box && from.robotId === event.robotId));
    if (lines.length)
      await tx.insert(pitLines).values(
        lines.map((l, position) => ({ eventId: event.id, list: l.list, section: l.section, name: l.name, amount: l.amount, box: l.box, itemId: l.itemId, partId: l.partId, position, createdBy: memberId })),
      );
    return event.id;
  });
}

export async function editEvent(eventId: string, fields: EventFields) {
  const rows = await db.update(pitEvents).set(fields).where(eq(pitEvents.id, eventId)).returning({ id: pitEvents.id });
  if (!rows.length) throw new PitError("That event was deleted.");
}

export async function closeEvent(eventId: string, closed: boolean) {
  const rows = await db.update(pitEvents).set({ closedAt: closed ? new Date() : null }).where(eq(pitEvents.id, eventId)).returning({ id: pitEvents.id });
  if (!rows.length) throw new PitError("That event was deleted.");
}

export async function deleteEvent(eventId: string, memberId: string) {
  await db.transaction(async (tx) => {
    const [event] = await tx.select().from(pitEvents).where(eq(pitEvents.id, eventId)).for("update");
    if (!event) throw new PitError("That event was already deleted.");
    const photos = await tx.select({ key: pitLines.photoPath }).from(pitLines).where(and(eq(pitLines.eventId, eventId), isNotNull(pitLines.photoPath)));
    await deleteToTrash(tx, { kind: "pit_event", label: event.name, root: pitEvents, where: eq(pitEvents.id, eventId), memberId, fileKeys: photos.map((p) => p.key!) });
  });
}

// Adds a line, or changes one. A BOM spare's name, heading and amount are the part's own: only its
// box is kept.
export async function saveLine(eventId: string, ref: LineRef | null, list: PitList, fields: LineFields, memberId: string) {
  await db.transaction(async (tx) => {
    const event = await openEvent(tx, eventId);
    if (!ref) {
      await tx.insert(pitLines).values({ eventId, list, ...fields, position: await nextPosition(tx, eventId), createdBy: memberId });
      return;
    }
    const line = await lineOf(tx, event, ref, memberId);
    await tx
      .update(pitLines)
      .set(line.partId ? { box: fields.box } : fields)
      .where(eq(pitLines.id, line.id));
  });
}

export async function addLines(eventId: string, list: PitList, section: string | null, lines: PastedLine[], memberId: string) {
  await db.transaction(async (tx) => {
    await openEvent(tx, eventId);
    const from = await nextPosition(tx, eventId);
    await tx.insert(pitLines).values(lines.map((l, i) => ({ eventId, list, section, ...l, position: from + i, createdBy: memberId })));
  });
}

// The team's tool list into an event that has no tools yet. The event's row is held, so two people
// pressing it at once don't add it twice.
export async function addTeamTools(eventId: string, memberId: string) {
  await db.transaction(async (tx) => {
    await tx.select({ id: pitEvents.id }).from(pitEvents).where(eq(pitEvents.id, eventId)).for("update");
    await openEvent(tx, eventId);
    const [has] = await tx.select({ id: pitLines.id }).from(pitLines).where(and(eq(pitLines.eventId, eventId), eq(pitLines.list, "tools"))).limit(1);
    if (!has) await insertTeamTools(tx, eventId, await nextPosition(tx, eventId), memberId);
  });
}

export async function deleteLine(eventId: string, lineId: string, memberId: string) {
  await db.transaction(async (tx) => {
    const event = await openEvent(tx, eventId);
    const line = await lineOf(tx, event, { id: lineId }, memberId);
    // A spare the BOM still asks for would come straight back.
    const [part] = line.partId ? await tx.select({ need: parts.spareQty, removed: parts.removedFromCadAt }).from(parts).where(eq(parts.id, line.partId)) : [];
    if (part && part.need > 0 && !part.removed) throw new PitError("This spare comes from the BOM. Set the part's spares needed to 0 to take it off.");
    await deleteToTrash(tx, { kind: "pit_line", label: `${line.name} (${event.name})`, root: pitLines, where: eq(pitLines.id, line.id), memberId, fileKeys: line.photoPath ? [line.photoPath] : [] });
  });
}

// Ticks or unticks a line; answers with the tick as it now stands. Someone ticked it first: theirs
// stays.
export async function setTick(eventId: string, ref: LineRef, what: Stage, on: boolean, memberId: string): Promise<PitTick | null> {
  return db.transaction(async (tx) => {
    const event = await openEvent(tx, eventId);
    const line = await lineOf(tx, event, ref, memberId);
    if (!on) {
      await tx.delete(pitTicks).where(and(eq(pitTicks.lineId, line.id), eq(pitTicks.what, what)));
      return null;
    }
    await tx.insert(pitTicks).values({ lineId: line.id, what, memberId }).onConflictDoNothing();
    const [tick] = await tx
      .select({ by: members.name, at: pitTicks.at })
      .from(pitTicks)
      .leftJoin(members, eq(members.id, pitTicks.memberId))
      .where(and(eq(pitTicks.lineId, line.id), eq(pitTicks.what, what)));
    return { by: tick.by, at: tick.at.toISOString() };
  });
}

// Returns the photo it replaced (or null), for the caller to delete once this is saved.
export async function setPhoto(eventId: string, ref: LineRef, key: string | null, memberId: string): Promise<string | null> {
  return db.transaction(async (tx) => {
    const event = await openEvent(tx, eventId);
    const line = await lineOf(tx, event, ref, memberId);
    await tx.update(pitLines).set({ photoPath: key }).where(eq(pitLines.id, line.id));
    return line.photoPath === key ? null : line.photoPath;
  });
}
