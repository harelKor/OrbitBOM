"use client";

import { useState } from "react";
import { Chevron } from "@/components/ui/Chevron";
import { LocalTime } from "@/components/ui/LocalTime";
import type { StoryEvent, StoryKind } from "@/lib/parts/story";

// The part window's Life story (Harel, 2026-12-31): its statuses, who moved them, QAs, batches, In Robot
// and its comments, newest first (lib/parts/story.ts). Read only, fetched the first time it's opened.
const DOT: Record<StoryKind, string> = {
  added: "bg-subtle",
  status: "bg-accent",
  made: "bg-sky-500",
  qa: "bg-emerald-500",
  batch: "bg-violet-500",
  robot: "bg-amber-500",
  comment: "bg-fg-2",
  edit: "bg-line-strong",
};

type Loaded = { story: StoryEvent[]; more: boolean } | { error: string };

export function PartStory({ partId }: { partId: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const toggle = () => {
    setOpen((o) => !o);
    if (loaded && !("error" in loaded)) return;
    setLoaded(null);
    fetch(`/api/parts/${partId}/story`, { cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as Loaded) : { error: ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't load the story." }))
      .catch(() => ({ error: "Couldn't load the story. Check your connection." }))
      .then(setLoaded);
  };
  return (
    <section className="rounded-xl border border-line">
      <button type="button" onClick={toggle} aria-expanded={open} className="press flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm font-semibold">
        <Chevron open={open} />
        Life story
      </button>
      {open && (
        <div className="border-t border-line px-3 py-2">
          {!loaded ? (
            <p className="py-2 text-sm text-muted">Loading…</p>
          ) : "error" in loaded ? (
            <p className="py-2 text-sm text-rose-600">{loaded.error}</p>
          ) : !loaded.story.length ? (
            <p className="py-2 text-sm text-muted">Nothing has happened to this part yet.</p>
          ) : (
            <ol className="relative space-y-3 py-1 before:absolute before:top-2 before:bottom-2 before:left-[0.3125rem] before:w-px before:bg-line">
              {loaded.story.map((e) => (
                <li key={e.key} className="relative pl-6">
                  <span aria-hidden className={`absolute top-1.5 left-0 h-2.5 w-2.5 rounded-full ring-2 ring-surface ${e.bad ? "bg-rose-600" : DOT[e.kind]}`} />
                  <p className={`text-sm font-medium ${e.bad ? "text-rose-700 dark:text-rose-300" : "text-fg"}`}>{e.text}</p>
                  <p className="text-xs text-subtle">
                    {e.by && (
                      <>
                        <bdi translate="no">{e.by}</bdi>
                        {" · "}
                      </>
                    )}
                    <LocalTime at={e.at} />
                  </p>
                  {e.detail && (
                    <p dir="auto" translate="no" className="mt-0.5 line-clamp-4 text-xs whitespace-pre-line text-fg-2">
                      {e.detail}
                    </p>
                  )}
                  {e.photo && (
                    <a href={e.photo} target="_blank" rel="noreferrer" className="mt-1 block w-fit" aria-label="Open the photo">
                      {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived R2 link */}
                      <img src={e.photo} alt="" loading="lazy" className="h-20 rounded-md object-cover" />
                    </a>
                  )}
                </li>
              ))}
              {loaded.more && <li className="pl-6 text-xs text-subtle">Older changes aren&apos;t shown.</li>}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
