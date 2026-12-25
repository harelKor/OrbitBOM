"use client";

import { useState, useTransition } from "react";
import { editPitEvent, startPitEvent } from "@/app/(app)/pit/actions";
import { Dialog } from "@/components/Dialog";
import type { PitEvent } from "@/lib/data/pit";
import type { PitRobot } from "@/lib/pit/view";
import { safeAction } from "@/lib/safeAction";

// A new event (starting with another one's lines) or an event's name, date and robot.
export function EventWindow({ event, events, robots, suggested, onClose, onDone }: { event: PitEvent | null; events: PitEvent[]; robots: PitRobot[]; suggested: string | null; onClose: () => void; onDone: (id: string | null) => void }) {
  const [name, setName] = useState(event?.name ?? "");
  const [startsOn, setStartsOn] = useState(event?.startsOn ?? "");
  const [robotId, setRobotId] = useState(event ? (event.robotId ?? "") : (suggested ?? ""));
  const [copyFrom, setCopyFrom] = useState(events[0]?.id ?? "team");
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // The event's own robot stays in the list when it's no longer offered (an old project).
  const options = event?.robotId && !robots.some((r) => r.id === event.robotId) ? [...robots, { id: event.robotId, name: event.robotName ?? "", spares: false, needs: 0 }] : robots;

  const save = () =>
    start(async () => {
      const fields = { name, startsOn: startsOn || null, robotId: robotId || null };
      const r = await safeAction(() => (event ? editPitEvent(event.id, fields) : startPitEvent(fields, copyFrom || null)));
      if (r.error) return setError(r.error);
      onDone(event ? null : (r.id ?? null));
    });

  return (
    <Dialog open onClose={onClose} title={event ? "Edit event" : "New event"} sheet>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label className="block">
          <span className="label">Event</span>
          <input className="input" dir="auto" value={name} maxLength={120} autoFocus onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">First day</span>
          <input type="date" className="input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Robot</span>
          <select className="input" value={robotId} onChange={(e) => setRobotId(e.target.value)}>
            <option value="">No robot</option>
            {options.map((r) => (
              <option key={r.id} value={r.id} translate="no">
                {r.name}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-muted">Its parts that need spares join the list by themselves.</span>
        </label>
        {!event && (
          <label className="block">
            <span className="label">Start with the list of</span>
            <select className="input" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              {events.map((e) => (
                <option key={e.id} value={e.id} translate="no">
                  {e.name}
                </option>
              ))}
              <option value="team">The team&apos;s tool list</option>
              <option value="">An empty list</option>
            </select>
          </label>
        )}
        {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
        <button type="submit" className="btn-primary min-h-11" disabled={busy || !name.trim()}>
          {event ? "Save" : "Start event"}
        </button>
      </form>
    </Dialog>
  );
}
