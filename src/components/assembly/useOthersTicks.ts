"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ticksWord } from "@/lib/assembly/doing";
import type { AssemblyData } from "@/lib/data/assembly";

const EVERY_MS = 30_000;

// What the other phones at the bench ticked, and who is on which step, shows here too (Harel, 2026-12-29: two
// students built the same step). Asked when the page comes back on screen and every half minute while
// it's seen; the page is read again only when the answer isn't what it shows.
export function useOthersTicks(robotId: string, data: AssemblyData) {
  const router = useRouter();
  const mine = useRef("");
  useEffect(() => {
    mine.current = ticksWord(
      data.steps.filter((s) => !s.draft).map((s) => ({ at: s.tick?.at ?? null, updatedAt: s.updatedAt ?? "" })),
      data.steps.flatMap((s) => (s.working ? [{ step: s.id, member: s.working.id }] : [])),
    );
  }, [data]);
  useEffect(() => {
    let last: string | null = null; // read again for this one already: never twice for the same answer
    let gone = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch(`/api/robots/${robotId}/assembly/ticks`).catch(() => null);
      const word = r?.ok ? ((await r.json().catch(() => null)) as { word?: string } | null)?.word : undefined;
      if (gone || !word || word === mine.current || word === last) return;
      last = word;
      router.refresh();
    };
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [robotId, router]);
}
