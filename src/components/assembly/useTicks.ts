"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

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

export function useTicks(key: string): [ReadonlySet<string>, (ids: readonly string[], on: boolean) => void] {
  const raw = useSyncExternalStore(listen, () => read(key), () => "");
  const ticks = useMemo(() => {
    try {
      const v: unknown = JSON.parse(raw || "[]");
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
    } catch {
      return new Set<string>();
    }
  }, [raw]);
  const set = useCallback(
    (ids: readonly string[], on: boolean) => {
      const next = new Set(ticks);
      for (const id of ids) if (on) next.add(id);
      else next.delete(id);
      const text = JSON.stringify([...next]);
      memory.set(key, text);
      try {
        localStorage.setItem(key, text);
      } catch {
        // Kept in memory.
      }
      heard.forEach((f) => f());
    },
    [ticks, key],
  );
  return [ticks, set];
}
