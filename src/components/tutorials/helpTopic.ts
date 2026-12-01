"use client";

import { useEffect, useSyncExternalStore } from "react";

// The window on top claims the "?" while it's open: the part window calls useHelpTopic("part"),
// so "?" shows the part window's tutorial instead of the page's. A stack, so a window opened from
// another one hands back to it when it closes. Tutorials list the windows they explain as
// "window:<key>" in `help`.
let stack: string[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function useHelpTopic(key: string | null, active = true) {
  useEffect(() => {
    if (!key || !active) return;
    stack = [...stack, key];
    emit();
    return () => {
      const i = stack.lastIndexOf(key);
      if (i >= 0) stack = [...stack.slice(0, i), ...stack.slice(i + 1)];
      emit();
    };
  }, [key, active]);
}

export function useWindowTopic() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => stack.at(-1) ?? null,
    () => null,
  );
}
