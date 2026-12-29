"use client";

import { usePathname, useRouter } from "next/navigation";
import { useMemo } from "react";
import { Dialog } from "@/components/Dialog";
import { PAGE_KEYS } from "@/components/shell/shortcutKeys";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { categoryById, tutorialHref, videoOf } from "@/lib/tutorials";
import { topics } from "@/lib/tutorials/help";
import { inHebrew } from "@/lib/tutorials/hebrew";
import { useWindowTopic } from "./helpTopic";
import { AudienceChips } from "./parts";
import { inline } from "./Prose";
import { TutorialVideo } from "./TutorialVideo";
import { useHebrewTutorials } from "./useHebrewTutorials";

// The "?" window: the tutorial for what's on screen, short: what it's for, who does it, its first
// clip, its steps. A tap anywhere on it opens the whole tutorial (a step: at that step); the
// window closes as the page changes (Harel, 2026-12-01).
export default function HelpWindow({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const windowTopic = useWindowTopic();
  // Read when it opens: the page's query (?machine=…) picks the tutorial too.
  const found = useMemo(() => (open ? topics.topic(pathname, window.location.search, windowTopic) : null), [open, pathname, windowTopic]);
  // Hebrew mode: the tutorial's Hebrew copy, read right to left.
  const he = useHebrewTutorials();
  const heCopy = found && he?.[found.slug];
  const t = found && heCopy ? inHebrew(found, heCopy) : found;
  const dir = heCopy ? "rtl" : undefined;
  const go = (href: string) => {
    onClose();
    router.push(href);
  };

  const cat = t ? categoryById(t.category) : null;
  const clip = t ? t.steps.map((s) => ({ video: videoOf(s.video), phone: s.phone })).find((s) => s.video) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      sheet
      title={
        <span className="flex items-center gap-2">
          <Icon name="help" className="h-5 w-5 text-accent dark:text-[#8aa0ff]" />
          Help for this page
        </span>
      }
    >
      {t ? (
        <div className="space-y-4">
          {/* The whole card opens the tutorial. Not a link around links: the steps below are their own. */}
          <div
            role="link"
            tabIndex={0}
            onClick={() => go(tutorialHref(t))}
            onKeyDown={(e) => {
              if (e.key === "Enter") go(tutorialHref(t));
            }}
            dir={dir}
            className="group -m-2 cursor-pointer space-y-3 rounded-xl p-2 transition-colors hover:bg-raised active:scale-[0.99]"
          >
            {cat && (
              <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-subtle uppercase">
                <Icon name={cat.icon} className="h-3.5 w-3.5" />
                {cat.title}
              </div>
            )}
            <h3 translate="no" className="display text-2xl leading-tight text-accent dark:text-[#8aa0ff]">{t.title}</h3>
            <p translate="no" className="text-fg-2">{t.summary}</p>
            <AudienceChips who={t.who} minutes={t.minutes} />
            {clip?.video && <TutorialVideo id={clip.video.id} w={clip.video.w} h={clip.video.h} phone={clip.phone} />}
          </div>

          <ol dir={dir} className="divide-y divide-line overflow-hidden rounded-xl border border-line">
            {t.steps.map((s, i) => (
              <li key={i}>
                <button type="button" onClick={() => go(tutorialHref(t, i + 1))} className="flex w-full items-center gap-3 px-3 py-2 text-start text-sm hover:bg-raised pointer-coarse:min-h-11">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/12 text-xs font-bold text-accent tabular-nums dark:text-[#8aa0ff]">{i + 1}</span>
                  <span translate="no" className="min-w-0 flex-1 text-fg-2">{inline(s.title)}</span>
                  {videoOf(s.video) && <Icon name="play" className="h-4 w-4 shrink-0 text-subtle" />}
                </button>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <FastLink href="/tutorials" onClick={onClose} className="btn">
              <Icon name="book" className="h-4 w-4" />
              All tutorials
            </FastLink>
            <button type="button" onClick={() => go(tutorialHref(t))} className="btn-primary">
              Open the full tutorial
              <Icon name="arrow" className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4 text-fg-2">
          <p>There&rsquo;s no tutorial for this page yet. The Tutorials page has every topic, and the search box at the top answers questions like &ldquo;how do I count parts made&rdquo;.</p>
          <FastLink href="/tutorials" onClick={onClose} className="btn-primary">
            <Icon name="book" className="h-4 w-4" />
            All tutorials
          </FastLink>
        </div>
      )}
      <ShortcutList />
    </Dialog>
  );
}

const KBD = "rounded border border-line-strong bg-raised px-1.5 py-0.5 font-sans text-xs font-semibold text-fg-2";

// The keyboard's shortcuts, closed at first; not on a phone, which has no keys.
function ShortcutList() {
  const row = (keys: string[], label: string) => (
    <div key={label} className="flex items-center gap-2">
      <span translate="no" className="flex w-24 shrink-0 gap-1">
        {keys.map((k) => <kbd key={k} className={KBD}>{k}</kbd>)}
      </span>
      <span>{label}</span>
    </div>
  );
  return (
    <details className="group/keys mt-4 border-t border-line pt-3 text-sm text-fg-2 pointer-coarse:hidden">
      <summary className="press flex cursor-pointer list-none items-center gap-2 font-semibold hover:text-fg [&::-webkit-details-marker]:hidden">
        <Icon name="chevron" className="h-4 w-4 transition-transform group-open/keys:rotate-90" />
        Keyboard shortcuts
      </summary>
      <div className="mt-3 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        {PAGE_KEYS.map((p) => row(["Shift", p.key], p.label))}
        {row(["Ctrl", "K"], "Search")}
        {row(["Ctrl", "Z"], "Undo")}
        {row(["Ctrl", "Y"], "Redo")}
        {row(["?"], "Help for this page")}
      </div>
    </details>
  );
}
