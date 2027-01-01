"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { tickWiring } from "@/app/(app)/wiring-actions";
import { toast } from "@/components/ui/Toaster";
import type { WiringTick } from "@/lib/data/wiring";
import { safeAction } from "@/lib/safeAction";

type Ticks = Record<string, WiringTick>;
const EVERY_MS = 20_000;

// What's done, shown at once and saved behind it; what others ticked comes in by itself. `robotId` null: a
// sandbox, which saves nothing.
export function useTicks(robotId: string | null, first: Ticks, me: string) {
  const [ticks, setTicks] = useState(first);
  const saving = useRef(0);
  const turn = useRef(0); // moves with every tick, so an answer asked for before it is dropped

  const read = useCallback(async () => {
    if (!robotId || saving.current) return;
    const asked = turn.current;
    const r = await fetch(`/api/robots/${robotId}/wiring/ticks`).catch(() => null);
    if (!r?.ok) return;
    const { ticks: fresh } = (await r.json()) as { ticks: Ticks };
    if (asked === turn.current && !saving.current) setTicks(fresh);
  }, [robotId]);

  useEffect(() => {
    if (!robotId) return;
    const look = () => document.visibilityState === "visible" && void read();
    const t = setInterval(look, EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", look);
    };
  }, [robotId, read]);

  const tick = useCallback(
    async (keys: string[], on: boolean) => {
      turn.current++;
      const at = new Date().toISOString();
      setTicks((was) => {
        const next = { ...was };
        for (const k of keys)
          if (!on) delete next[k];
          else next[k] ??= { name: me, at };
        return next;
      });
      if (!robotId) return;
      saving.current++;
      const r = await safeAction(() => tickWiring(robotId, keys, on));
      saving.current--;
      if (!r.error) return;
      toast(r.error, true);
      void read();
    },
    [robotId, me, read],
  );
  return { ticks, tick };
}
