"use client";

import { useSyncExternalStore } from "react";
import { readKept, type Column } from "@/lib/assembly/apart";
import { placeKey, type Place } from "@/lib/assembly/groups";

// What was taken off so far stays on the device, so a window closed by accident loses nothing.
const listeners = new Set<() => void>();
const keyOf = (robotId: string, place: Place) => `orbit:apart:${robotId}:${placeKey(place)}`;
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const keptWork = (robotId: string, place: Place) => readKept(read(keyOf(robotId, place)));
export function keepWork(robotId: string, place: Place, work: { column: Column; alone: boolean } | null) {
  const key = keyOf(robotId, place);
  const had = read(key) !== null;
  try {
    if (work?.column.groups.length) localStorage.setItem(key, JSON.stringify({ v: 1, ...work, at: Date.now() }));
    else localStorage.removeItem(key);
  } catch {} // no room or no storage: the window still works
  if (had !== (read(key) !== null)) listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
// Whether something waits here to go on with.
export const useKeptWork = (robotId: string, place: Place) => useSyncExternalStore(subscribe, () => read(keyOf(robotId, place)) !== null, () => false);
