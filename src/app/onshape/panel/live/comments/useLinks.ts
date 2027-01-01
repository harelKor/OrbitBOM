"use client";

import { useEffect, useRef, useState } from "react";
import type { Picked } from "@/lib/panel/bridge";
import type { Live } from "@/lib/panel/live";
import type { Bridge } from "../useBridge";
import { canLink, entityOfPick, idOfPick, linkOf, type Linked } from "./links";

// One pick a comment being written is linked to. `linked`: undefined while its part is read, null when its edge or
// face couldn't be read, so only the part and the point go along.
export type Draft = { id: string; pick: Picked; linked: Linked | null | undefined };

// What's picked when writing starts is linked, and so is every pick after it. One taken off stays off for as long as
// it's picked. A comment has one whole part: the last one picked, and only while no edge or face is linked.
export function useLinks(b: Bridge, live: Live | null, on: boolean) {
  const [list, setList] = useState<Draft[]>([]);
  const [off, setOff] = useState<string[]>([]);
  const [seen, setSeen] = useState<Picked[] | null>(null);
  if (on && b.items !== seen) {
    setSeen(b.items);
    const now = b.items.filter(canLink).map((pick) => ({ id: idOfPick(pick), pick }));
    setOff(off.filter((id) => now.some((p) => p.id === id)));
    const fresh = now.filter((p) => !off.includes(p.id) && !list.some((l) => l.id === p.id));
    if (fresh.length) setList([...list, ...fresh.map((p) => ({ ...p, linked: entityOfPick(p.pick) ? undefined : null }))]);
  }
  // Read as soon as it's picked: by the time the words are written it's there.
  const reading = useRef(new Map<string, Promise<Linked | null>>());
  useEffect(() => {
    if (!live) return;
    for (const l of list)
      if (l.linked === undefined && !reading.current.has(l.id)) {
        const p = linkOf(b, live, l.pick).catch(() => null);
        reading.current.set(l.id, p);
        void p.then((linked) => setList((all) => all.map((x) => (x.id === l.id ? { ...x, linked } : x))));
      }
  }, [b, live, list]);

  const edges = list.filter((l) => entityOfPick(l.pick));
  const links = edges.length ? edges : list.slice(-1);
  return {
    links,
    drop: (id: string) => {
      setOff([...off, id]);
      setList(list.filter((l) => l.id !== id));
      reading.current.delete(id);
    },
    // All of them, read.
    ready: () => Promise.all(links.map(async (l) => ({ ...l, linked: l.linked === undefined ? ((await reading.current.get(l.id)) ?? null) : l.linked }))),
  };
}
