"use client";

import { Children, startTransition, useEffect, useMemo, useRef, useState } from "react";

const STEP = 40;
const JUMP_MS = 5000; // a link's card is only jumped to while the page is opening

// A long list's cards, drawn a batch at a time: the first `first` come with the page, the rest right
// after in interruptible renders, so the page shows and answers taps before hundreds of cards are
// ready. The page ends up exactly the same. Unlike useProgressive only this redraws at each batch,
// not the page around it. A card a link points at (#part-…) is scrolled to once it's drawn.
export function Gradual({ children, first = 24 }: { children: React.ReactNode; first?: number }) {
  const all = useMemo(() => Children.toArray(children), [children]);
  const [limit, setLimit] = useState(first);
  const total = all.length;
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id || document.getElementById(id)) return;
    waiting.current = id;
    const timer = setTimeout(() => (waiting.current = null), JUMP_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    const el = waiting.current && document.getElementById(waiting.current);
    if (el) {
      waiting.current = null;
      el.scrollIntoView({ block: "start" });
    }
    if (limit >= total) return;
    const id = setTimeout(() => startTransition(() => setLimit((l) => l + STEP)), 0);
    return () => clearTimeout(id);
  }, [limit, total]);
  return limit < total ? all.slice(0, limit) : all;
}
