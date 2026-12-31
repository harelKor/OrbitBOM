"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ticksWord } from "@/lib/assembly/doing";
import { behind, KEEPS_PAGE, layoutWord, mergeLive, sameSteps, withLive, type Live, type Words } from "@/lib/assembly/live";
import type { AssemblyData } from "@/lib/data/assembly";

const EVERY_MS = 30_000;

const wordOf = (data: AssemblyData) =>
  ticksWord(
    data.steps.filter((s) => !s.draft).map((s) => ({ at: s.tick?.at ?? null, updatedAt: s.updatedAt ?? "" })),
    data.steps.flatMap((s) => (s.working ? [{ step: s.id, member: s.working.id }] : [])),
  );

// The page's data with the ticks, "I'm on it" and In Robot counts that changed since the server drew it
// (lib/assembly/live.ts): this phone's own presses (`apply`, from their answers) and the other phones' at the
// bench (Harel, 2026-12-29: two students built the same step). Those are asked for when the page comes back on
// screen and every half minute while it's seen. The page itself is read again only when a step changed, the
// steps' order or a sub-assembly did, or parts arrived, passed QA or changed their amount (`behind`).
// `recheck`: ask now (a press whose answer never came may have been saved).
export function useLiveTicks(robotId: string, sent: AssemblyData) {
  const router = useRouter();
  const [live, setLive] = useState<{ on: AssemblyData; live: Live }>({ on: sent, live: {} });
  // The server drew the page again: its data has all of it.
  const shown = live.on === sent ? live.live : null;
  const data = useMemo(() => (shown ? withLive(sent, shown) : sent), [sent, shown]);
  // The page as it is now, for an answer to a press made before the server drew it again.
  const now = useRef(sent);
  const mine = useRef<{ word: string; data: AssemblyData; words: Words }>({ word: "", data, words: {} });
  // Neither moves with a tick.
  const words = useMemo<Words>(() => ({ layout: layoutWord(sent), stock: sent.stockWord }), [sent]);
  useEffect(() => {
    now.current = sent;
    mine.current = { word: wordOf(data), data, words };
  }, [sent, data, words]);
  const apply = useCallback((l: Live) => setLive((x) => ({ on: now.current, live: mergeLive(x.on === now.current ? x.live : {}, l) })), []);
  const asked = useRef<() => void>(() => {});
  useEffect(() => {
    let last: string | null = null; // read again for this one already: never twice for the same answer
    let askedFor: Words = {};
    let stockAt = 0; // when the page was last read for the parts
    let gone = false;
    const ask = async (woke = false) => {
      if (document.visibilityState !== "visible") return;
      const r = await fetch(`/api/robots/${robotId}/assembly/ticks?have=${encodeURIComponent(mine.current.word)}`).catch(() => null);
      const got = r?.ok ? ((await r.json().catch(() => null)) as ({ word?: string; steps?: { id: string; updatedAt: string }[]; live?: Live } & Words) | null) : null;
      const word = got?.word;
      if (gone || !word) return;
      const moved = word !== mine.current.word && word !== last;
      const rows = moved && got.live && got.steps && sameSteps(mine.current.data, got.steps) ? got.live : null;
      if (rows) {
        last = word;
        apply(rows);
      }
      if (!(moved && !rows) && !behind(mine.current.words, got, askedFor, { woke, sinceStock: Date.now() - stockAt })) return;
      // Somebody is writing a step or watching one: the next time round.
      if (document.querySelector(`[${KEEPS_PAGE}]`)) return;
      last = word;
      askedFor = { layout: got.layout, stock: got.stock };
      stockAt = Date.now();
      router.refresh();
    };
    asked.current = () => void ask();
    const timer = setInterval(ask, EVERY_MS);
    const seen = () => void ask(true);
    document.addEventListener("visibilitychange", seen);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [robotId, router, apply]);
  const recheck = useCallback(() => asked.current(), []);
  return { data, apply, recheck };
}
