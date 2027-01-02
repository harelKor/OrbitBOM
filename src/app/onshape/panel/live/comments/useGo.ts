"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { Live } from "@/lib/panel/live";
import type { Bridge } from "../useBridge";
import { goTo, goToLink, type Here, type Spot } from "./links";

// To a comment when it's opened: the camera turns to it and what it's linked to is picked. `links`: what each of its
// links is here now, null while they're read. `stay`: it opens without moving the camera; `view` goes there when asked.
export function useGo(b: Bridge, live: Live | null, c: (Spot & { id: string }) | null, stay = false) {
  const [now, setNow] = useState<{ id: string; links: Here[]; error: string | null } | null>(null);
  const id = c?.id ?? null;
  const ready = b.bridge >= 2 && !!b.place && !!live;
  const [turn, setTurn] = useState(0);
  const start = useEffectEvent(() =>
    goTo(b, live, c!, stay).then(
      (links) => ({ links, error: null }),
      (e) => ({ links: [], error: e instanceof Error ? e.message : "Onshape didn't answer." }),
    ),
  );
  useEffect(() => {
    if (!id || !ready) return;
    let on = true;
    void start().then((r) => on && setNow({ id, ...r }));
    return () => {
      on = false;
    };
  }, [id, ready, turn]);
  const mine = now && now.id === id ? now : null;
  return {
    links: mine?.links ?? null,
    error: mine?.error ?? null,
    again: () => setTurn((n) => n + 1),
    view: () => void (c && goTo(b, live, c).catch((e) => mine && setNow({ ...mine, error: e instanceof Error ? e.message : "Onshape didn't answer." }))),
    press: (l: Here) => void goToLink(b, l).catch((e) => mine && setNow({ ...mine, error: e instanceof Error ? e.message : "Onshape didn't answer." })),
  };
}
