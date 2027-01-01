"use client";

import { useEffect, useRef, useState } from "react";
import { Comment } from "../comments/Comment";
import { useBridge } from "../useBridge";

// A pin pressed: its comment opens right there, as on the CAD page (Harel, 2027-01-01). The strip says which one and
// hands over what it knows, so nothing is read twice. Pressing the model closes it, unless something is being written.
export function BesidePin() {
  const b = useBridge();
  const { tell, pop, tap } = b;
  const [big, setBig] = useState(false);
  const [draft, setDraft] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const open = !!pop;
  useEffect(() => {
    const el = box.current;
    if (!el || !open) return;
    if (big) return tell({ type: "size", w: 1e5, h: 1e5, full: true });
    const send = () => tell({ type: "size", w: Math.ceil(el.offsetWidth), h: Math.ceil(el.offsetHeight) });
    const watch = new ResizeObserver(send);
    watch.observe(el);
    send();
    return () => watch.disconnect();
  }, [tell, open, big]);

  const close = () => tell({ type: "pop", data: null });
  const [seenTap, setSeenTap] = useState(tap);
  const [closing, setClosing] = useState(0);
  if (tap !== seenTap) {
    setSeenTap(tap);
    if (!draft && !big) setClosing(tap);
  }
  useEffect(() => {
    if (closing) tell({ type: "pop", data: null });
  }, [closing, tell]);

  if (!pop) return null;
  return (
    <div ref={box} className="w-100 bg-surface text-sm text-fg" data-onshape-panel>
      <Comment key={pop.c.id} b={b} live={pop.live} query={pop.query} reload={() => tell({ type: "again" })} big={setBig} c={pop.c} turn={pop.turn} onDraft={setDraft} onAll={() => tell({ type: "open", path: pop.all })} onClose={close} />
    </div>
  );
}
