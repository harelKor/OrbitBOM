"use client";

import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef } from "react";

const EVERY_MS = 5000;
const AGAIN_MS = 20_000; // a refresh that brought nothing isn't asked for again at once

// While a Design Review is presented, what others write from their phones shows here within seconds
// (Harel, 2026-12-29). `word`: the comments as this page has them (lib/reviews/word.ts); the page is
// read again only when the server's isn't the same.
export function useOthersComments(robotId: string, on: boolean, word: string | undefined) {
  const router = useRouter();
  const mine = useRef(word);
  useEffect(() => {
    mine.current = word;
  }, [word]);
  const active = on && word !== undefined;
  useEffect(() => {
    if (!active) return;
    let last = { word: "", at: 0 };
    let gone = false;
    let asking = false; // a slow answer isn't asked over
    const ask = async () => {
      if (asking || document.visibilityState !== "visible") return;
      asking = true;
      const r = await fetch(`/api/robots/${robotId}/comments/word`).catch(() => null);
      const now = r?.ok ? ((await r.json().catch(() => null)) as { word?: string } | null)?.word : undefined;
      asking = false;
      if (gone || !now || now === mine.current || (now === last.word && Date.now() - last.at < AGAIN_MS)) return;
      last = { word: now, at: Date.now() };
      startTransition(() => router.refresh());
    };
    const timer = setInterval(ask, EVERY_MS);
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [robotId, active, router]);
}
