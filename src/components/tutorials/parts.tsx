import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { categoryById, tutorialHref, videoOf } from "@/lib/tutorials";
import type { Audience, Tutorial } from "@/lib/tutorials/types";

// Small pieces shared by the Tutorials pages and the "?" popup.

const AUDIENCE: Record<Audience, { label: string; className: string }> = {
  everyone: { label: "Everyone", className: "border-line-strong text-fg-2" },
  build: { label: "Build Team", className: "border-amber-400/60 bg-amber-400/10 text-amber-800 dark:text-amber-300" },
  cad: { label: "CAD Team", className: "border-sky-400/60 bg-sky-400/10 text-sky-800 dark:text-sky-300" },
  admin: { label: "Admins", className: "border-rose-400/60 bg-rose-400/10 text-rose-800 dark:text-rose-300" },
};

export function AudienceChips({ who, minutes }: { who: Audience[]; minutes?: number }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {who.map((w) => (
        <span key={w} className={`rounded-full border px-2 py-0.5 text-xs font-medium ${AUDIENCE[w].className}`}>
          {AUDIENCE[w].label}
        </span>
      ))}
      {minutes && (
        <span className="flex items-center gap-1 text-xs text-subtle">
          <Icon name="clock" className="h-3.5 w-3.5" />
          {minutes} min read
        </span>
      )}
    </div>
  );
}

// A tutorial as a row in a list: icon, title, summary, step count.
export function TutorialRow({ t, showCategory = false }: { t: Tutorial; showCategory?: boolean }) {
  const cat = categoryById(t.category);
  const videos = t.steps.filter((s) => videoOf(s.video)).length;
  return (
    <FastLink
      href={tutorialHref(t)}
      className="group flex items-start gap-3 rounded-xl border border-line bg-surface p-3.5 transition-colors hover:border-accent/50 hover:bg-raised active:scale-[0.99]"
    >
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-accent dark:text-[#8aa0ff]">
        <Icon name={cat?.icon ?? "book"} className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-fg group-hover:text-accent dark:group-hover:text-[#8aa0ff]" translate="no">{t.title}</span>
        <span translate="no" className="mt-0.5 line-clamp-2 block text-sm text-muted">{t.summary}</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
          {showCategory && cat && <span>{cat.title}</span>}
          <span className="tabular-nums">{t.steps.length} steps</span>
          {videos > 0 && (
            <span className="flex items-center gap-1 tabular-nums">
              <Icon name="play" className="h-3.5 w-3.5" />
              {videos} videos
            </span>
          )}
        </span>
      </span>
      <Icon name="chevron" className="mt-2 h-4 w-4 shrink-0 text-subtle" />
    </FastLink>
  );
}
