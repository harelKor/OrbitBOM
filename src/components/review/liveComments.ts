"use client";

import { useEffect, useRef, useState } from "react";
import type { ReviewComment } from "@/lib/data/cadReview";
import type { DesignReview } from "@/lib/reviews/designReviews";
import { keepSame } from "@/lib/same";

// The CAD page's comments, kept live without drawing the page again (Wave 4, Harel 2026-12-31): a save
// says so with `commentsChanged()` and the page asks /api/robots/<id>/comments at once; others' saves
// show within 10 s (5 s while presenting), when the comments word moved. Comments that didn't change
// stay the same objects, so their rows don't draw again.
const listening = new Set<() => void>();

// A comment, reply, snip or Design Review tag was saved. False when no CAD page is listening (the
// Onshape panel): the caller refreshes its page itself then.
export function commentsChanged(): boolean {
  listening.forEach((f) => f());
  return listening.size > 0;
}

type Live = { comments: ReviewComment[]; designReviews: DesignReview[]; word: string };

// A comment's version tag comes from the page's version trees, which this route doesn't read: one
// already on the page keeps its tag.
export function withTags(was: readonly ReviewComment[], next: ReviewComment[]): ReviewComment[] {
  const old = new Map(was.map((c) => [c.id, c]));
  return next.map((c) => (!c.version && old.get(c.id)?.version ? { ...c, version: old.get(c.id)!.version } : c));
}

export function useLiveComments(robotId: string, server: Live, fast: boolean): Live {
  const [live, setLive] = useState<Live & { base: ReviewComment[] }>(() => ({ ...server, base: server.comments }));
  // A page refresh (a new version, an Update) brings the newest of everything: it starts from there.
  let now = live;
  if (live.base !== server.comments) {
    now = { ...server, base: server.comments };
    setLive(now);
  }
  const word = useRef(now.word);
  useEffect(() => {
    word.current = live.word;
  }, [live.word]);
  useEffect(() => {
    let gone = false;
    let asking = false;
    let again = false; // a save while a question was out: asked once more after it
    const ask = async () => {
      if (asking) return void (again = true);
      asking = true;
      const r = await fetch(`/api/robots/${robotId}/comments?have=${encodeURIComponent(word.current)}`, { cache: "no-store" }).catch(() => null);
      const d = r?.ok ? ((await r.json().catch(() => null)) as Partial<Live> | null) : null;
      asking = false;
      if (gone) return;
      if (d?.word && d.comments && d.designReviews) {
        const { comments, designReviews } = d;
        word.current = d.word;
        setLive((l) => ({ ...l, word: d.word!, comments: keepSame(l.comments, withTags(l.comments, comments)), designReviews: keepSame(l.designReviews, designReviews) }));
      }
      if (again) {
        again = false;
        void ask();
      }
    };
    const poll = () => document.visibilityState === "visible" && void ask();
    const timer = setInterval(poll, fast ? 5000 : 10_000);
    document.addEventListener("visibilitychange", poll);
    listening.add(ask);
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      listening.delete(ask);
    };
  }, [robotId, fast]);
  return now;
}
