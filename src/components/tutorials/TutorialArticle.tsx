import Image from "next/image";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { categoryById, fillHref, neighbours, tutorialBySlug, tutorialHref, videoOf } from "@/lib/tutorials";
import type { Tutorial } from "@/lib/tutorials/types";
import { AudienceChips, TutorialRow } from "./parts";
import { Prose } from "./Prose";
import { TutorialVideo } from "./TutorialVideo";

// One tutorial, whole: what it's for, who can do it, numbered steps with their clips, tips, what
// to do when it goes wrong, related tutorials, previous / next. Steps are #step-1… so the "?"
// popup and search open the right one.
export function TutorialArticle({ t, robotId }: { t: Tutorial; robotId: string | null }) {
  const cat = categoryById(t.category);
  const open = t.open ? fillHref(t.open.href, robotId) : null;
  const { prev, next } = neighbours(t.slug);
  const related = (t.related ?? []).map(tutorialBySlug).filter((r): r is Tutorial => !!r);

  return (
    <article className="min-w-0">
      <nav className="flex items-center gap-1 text-sm text-muted">
        <FastLink href="/tutorials" className="hover:text-fg hover:underline">
          Tutorials
        </FastLink>
        <Icon name="chevron" className="h-3.5 w-3.5 text-subtle" />
        {cat && (
          <FastLink href={`/tutorials/${cat.id}`} className="truncate hover:text-fg hover:underline">
            {cat.title}
          </FastLink>
        )}
      </nav>

      <header className="mt-2 space-y-3 border-b border-line pb-5">
        <h1 translate="no" className="display text-3xl leading-tight text-accent md:text-4xl dark:text-[#8aa0ff]">{t.title}</h1>
        <p translate="no" className="max-w-2xl text-base text-fg-2">{t.summary}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <AudienceChips who={t.who} minutes={t.minutes} />
          {open && (
            <FastLink href={open} className="btn-primary">
              {t.open?.label ?? "Open this page"}
              <Icon name="arrow" className="h-4 w-4" />
            </FastLink>
          )}
        </div>
      </header>

      <div className="mt-6 gap-8 xl:grid xl:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0 space-y-8">
          {t.intro && <Prose text={t.intro} />}

          <ol className="space-y-8">
            {t.steps.map((s, i) => {
              const video = videoOf(s.video);
              return (
                <li key={i} id={`step-${i + 1}`} className="scroll-mt-[calc(var(--topbar-h,2.75rem)+1rem)]">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-white tabular-nums shadow-sm">{i + 1}</span>
                    <div className="min-w-0 flex-1 space-y-3 pt-0.5">
                      <h2 translate="no" className="text-lg leading-snug font-semibold text-fg">{s.title}</h2>
                      <Prose text={s.body} />
                      {video ? (
                        <TutorialVideo id={video.id} w={video.w} h={video.h} phone={s.phone} />
                      ) : s.still ? (
                        <div className={`overflow-hidden rounded-xl border border-line shadow-sm ${s.phone ? "mx-auto max-w-[18rem]" : ""}`}>
                          <Image src={s.still} alt={s.title} width={s.phone ? 390 : 1280} height={s.phone ? 844 : 800} className="h-auto w-full" />
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>

          {!!t.tips?.length && (
            <section className="rounded-xl border border-emerald-400/40 bg-emerald-400/8 p-4">
              <h2 className="mb-2 flex items-center gap-2 font-semibold text-fg">
                <Icon name="spark" className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Tips
              </h2>
              <ul className="space-y-2">
                {t.tips.map((tip, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                    <Prose text={tip} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!!t.troubleshoot?.length && (
            <section>
              <h2 className="mb-2 flex items-center gap-2 font-semibold text-fg">
                <Icon name="wrench" className="h-4 w-4 text-subtle" />
                If something goes wrong
              </h2>
              <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
                {t.troubleshoot.map((x, i) => (
                  <details key={i} className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 font-medium text-fg hover:bg-raised pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
                      <Icon name="chevron" className="h-4 w-4 shrink-0 text-subtle transition-transform group-open:rotate-90" />
                      <span translate="no">{x.problem}</span>
                    </summary>
                    <div className="px-4 pb-3 pl-10">
                      <Prose text={x.fix} />
                    </div>
                  </details>
                ))}
              </div>
            </section>
          )}

          {related.length > 0 && (
            <section>
              <h2 className="mb-2 font-semibold text-fg">Related tutorials</h2>
              <div className="grid gap-2 md:grid-cols-2">
                {related.map((r) => (
                  <TutorialRow key={r.slug} t={r} />
                ))}
              </div>
            </section>
          )}

          <nav className="grid grid-cols-2 gap-2 border-t border-line pt-4">
            {prev ? (
              <FastLink href={tutorialHref(prev)} className="group rounded-xl border border-line p-3 hover:border-accent/50 hover:bg-raised active:scale-[0.99]">
                <span className="text-xs text-subtle">← Previous</span>
                <span translate="no" className="mt-0.5 line-clamp-2 block text-sm font-semibold text-fg">{prev.title}</span>
              </FastLink>
            ) : (
              <span />
            )}
            {next && (
              <FastLink href={tutorialHref(next)} className="group rounded-xl border border-line p-3 text-right hover:border-accent/50 hover:bg-raised active:scale-[0.99]">
                <span className="text-xs text-subtle">Next →</span>
                <span translate="no" className="mt-0.5 line-clamp-2 block text-sm font-semibold text-fg">{next.title}</span>
              </FastLink>
            )}
          </nav>
        </div>

        {/* On wide screens the steps stay beside the text as a map of the tutorial. */}
        <aside className="hidden xl:block">
          <div className="sticky top-[calc(var(--topbar-h,2.75rem)+1rem)] space-y-1 text-sm">
            <div className="mb-2 text-xs font-semibold tracking-wide text-subtle uppercase">In this tutorial</div>
            {t.steps.map((s, i) => (
              <a key={i} href={`#step-${i + 1}`} className="flex gap-2 rounded-md px-2 py-1 text-muted hover:bg-raised hover:text-fg">
                <span className="w-4 shrink-0 text-right font-semibold tabular-nums text-subtle">{i + 1}</span>
                <span translate="no" className="min-w-0">{s.title}</span>
              </a>
            ))}
          </div>
        </aside>
      </div>
    </article>
  );
}
