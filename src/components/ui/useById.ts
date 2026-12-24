"use client";

import { useLayoutEffect, useRef, useState } from "react";

// A list's handler made per item: byId(id) is the same function on every render, and calling it
// runs the newest `fn` with that id. Without it each card got a new function on every render of
// the page, so a memoized card could never be skipped.
export function useById<A extends unknown[], R>(fn: (id: string, ...args: A) => R): (id: string) => (...args: A) => R {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  const [byId] = useState(() => {
    const made = new Map<string, (...args: A) => R>();
    return (id: string) => {
      let f = made.get(id);
      if (!f) made.set(id, (f = (...args) => latest.current(id, ...args)));
      return f;
    };
  });
  return byId;
}
