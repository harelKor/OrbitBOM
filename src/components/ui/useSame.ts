"use client";

import { useMemo, useState } from "react";
import { keepSame } from "@/lib/same";

// A prop from the server, with whatever didn't change since the last render kept as the same
// objects (keepSame), so memoized cards skip the page refresh that follows every save.
export function useSame<T>(value: T): T {
  const [kept, setKept] = useState(value);
  // Compared once per value sent, not on every render (typing in a search box renders too).
  const next = useMemo(() => keepSame(kept, value), [kept, value]);
  // Stored only when something changed: `value` may be an object made anew on every render (the rest
  // of a component's props), and storing each one would render forever.
  if (next !== kept) setKept(next);
  return next;
}
