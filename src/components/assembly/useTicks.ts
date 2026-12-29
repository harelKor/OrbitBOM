"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { Tick } from "@/lib/assembly/fetch";

// Ticks kept on this device only (a step's "it's here" checklist), shared by whatever shows the same list.
const heard = new Set<() => void>();
const memory = new Map<string, string>(); // no storage (private window): the ticks last for the visit
const listen = (on: () => void) => {
  heard.add(on);
  window.addEventListener("storage", on);
  return () => {
    heard.delete(on);
    window.removeEventListener("storage", on);
  };
};
const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? memory.get(key) ?? "";
  } catch {
    return memory.get(key) ?? "";
  }
};

const parse = (raw: string): ReadonlySet<string> => {
  try {
    const v: unknown = JSON.parse(raw || "[]");
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set<string>();
  }
};
const write = (key: string, ids: readonly string[], on: boolean) => {
  const next = new Set(parse(read(key)));
  for (const id of ids) if (on) next.add(id);
  else next.delete(id);
  const text = JSON.stringify([...next]);
  memory.set(key, text);
  try {
    localStorage.setItem(key, text);
  } catch {
    // Kept in memory.
  }
};

export function useTicks(key: string): [ReadonlySet<string>, (ids: readonly string[], on: boolean) => void] {
  const raw = useSyncExternalStore(listen, () => read(key), () => "");
  const ticks = useMemo(() => parse(raw), [raw]);
  const set = useCallback(
    (ids: readonly string[], on: boolean) => {
      write(key, ids, on);
      heard.forEach((f) => f());
    },
    [key],
  );
  return [ticks, set];
}

// Several of those lists at once (Fetch: a part's tick in each step that takes it).
export function useManyTicks(keys: readonly string[]): [(t: Tick) => boolean, (ticks: readonly Tick[], on: boolean) => void] {
  const raw = useSyncExternalStore(listen, () => JSON.stringify(keys.map(read)), () => "[]");
  const lists = useMemo(() => new Map((JSON.parse(raw) as string[]).map((r, i) => [keys[i], parse(r)])), [raw, keys]);
  const has = useCallback((t: Tick) => !!lists.get(t.key)?.has(t.id), [lists]);
  const set = useCallback((ticks: readonly Tick[], on: boolean) => {
    for (const t of ticks) write(t.key, [t.id], on);
    heard.forEach((f) => f());
  }, []);
  return [has, set];
}
