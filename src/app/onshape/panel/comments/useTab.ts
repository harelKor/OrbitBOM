"use client";

import { useEffect, useState } from "react";
import type { Live } from "@/lib/panel/live";
import type { Bridge } from "../live/useBridge";

// What OrbitParts knows about the tab open in Onshape now, for this page beside the model: read when the tab changes
// and when something was saved (here or in the strip). Null while it's read, and outside the extension.
export function useTab(b: Bridge) {
  const [got, setGot] = useState<{ for: string; live: Live | null } | null>(null);
  const [turn, setTurn] = useState(0);
  const p = b.bridge >= 2 && b.place && b.place.kind !== "other" ? b.place : null;
  const at = p ? JSON.stringify({ did: p.did, wvm: p.wvm, wvmid: p.wvmid, eid: p.eid, studios: p.studios }) : null;
  const { again } = b;
  useEffect(() => {
    if (!at) return;
    let on = true;
    fetch("/api/panel/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: at })
      .then((r) => (r.ok ? (r.json() as Promise<Live>) : Promise.reject(new Error())))
      .then((live) => on && setGot({ for: at, live }))
      .catch(() => {}); // what it had stays; the page works without it
    return () => {
      on = false;
    };
  }, [at, again, turn]);
  return { live: got && got.for === at ? got.live : null, reload: () => setTurn((n) => n + 1) };
}
