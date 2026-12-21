import Image from "next/image";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { TUTORIALS_HE } from "@/content/tutorials/he";
import { categoryById, fillHref, neighbours, tutorialBySlug, tutorialHref, videoOf } from "@/lib/tutorials";
import type { Tutorial } from "@/lib/tutorials/types";
import { Dual } from "./Dual";
import { AudienceChips, TutorialRow } from "./parts";
import { Prose } from "./Prose";
import { TutorialVideo } from "./TutorialVideo";

// One tutorial, whole: what it's for, who can do it, numbered steps with their clips, tips, what
// to do when it goes wrong, related tutorials, previous / next. Steps are #step-1… so the "?"
// popup and search open the right one. Every piece of its text is drawn in English and, when the
// tutorial has a Hebrew copy, in Hebrew too; the page shows the member's language (`Dual.tsx`) and
// reads right to left in Hebrew.
export function TutorialArticle({ t, robotId }: { t: Tutorial; robotId: string | null }) {
  const he = TUTORIALS_HE[t.slug];
  const heOf = (slug: string) => TUTORIALS_HE[slug]?.title;
  const cat = categoryById(t.category);
  const open = t.open ? fillHref(t.open.href, robotId) : null;
  const { prev, next } = neighbours(t.slug);
  const related = (t.related ?? []).map(tutorialBySlug).filter((r): r is Tutorial => !!r);

  return (
    <article className={`min-w-0 ${he ? "he-rtl" : ""}`}>
      <nav className="flex items-center gap-1 text-sm text-muted">
        <FastLink href="/tutorials" className="hover:text-fg hover:underline">
          Tutorials
        </FastLink>
        <Icon name="chevron" className="he-flip h-3.5 w-3.5 text-subtle" />
        {cat && (
          <FastLink href={`/tutorials/${cat.id}`} className="truncate hover:text-fg hover:underline">
            {cat.title}
          </FastLink>
        )}
      </nav>

      <header className="mt-2 space-y-3 border-b border-line pb-5">
        <Dual as="h1" className="display text-3xl leading-tight text-accent md:text-4xl dark:text-[#8aa0ff]" en={t.title} he={he?.title} />
        <Dual as="p" className="max-w-2xl text-base text-fg-2" en={t.summary} he={he?.summary} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <AudienceChips who={t.who} minutes={t.minutes} />
          {open && (
            <FastLink href={open} className="btn-primary">
              {he?.open ? <Dual en={t.open?.label ?? "Open this page"} he={he.open} /> : (t.open?.label ?? "Open this page")}
              <Icon name="arrow" className="he-flip h-4 w-4" />
            </FastLink>
          )}
        </div>
      </header>

      <div className="mt-6 gap-8 xl:grid xl:grid-cols-[minmax(0,1fr)_13rem]">
        <div className="min-w-0 space-y-8">
          {t.intro && (he?.intro ? (
            <>
              <Prose text={t.intro} only="en" />
              <Prose text={he.intro} only="he" />
            </>
          ) : (
            <Prose text={t.intro} />
          ))}

          <ol className="space-y-8">
            {t.steps.map((s, i) => {
              const video = videoOf(s.video);
              const h = he?.steps?.[i];
              return (
                <li key={i} id={`step-${i + 1}`} className="scroll-mt-[calc(var(--topbar-h,2.75rem)+1rem)]">
                  <div className="flex items-start gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-bold text-white tabular-nums shadow-sm">{i + 1}</span>
                    <div className="min-w-0 flex-1 space-y-3 pt-0.5">
                      <Dual as="h2" className="text-lg leading-snug font-semibold text-fg" en={s.title} he={h?.title} />
                      {h?.body ? (
                        <>
                          <Prose text={s.body} only="en" />
                          <Prose text={h.body} only="he" />
                        </>
                      ) : (
                        <Prose text={s.body} />
                      )}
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
                    {he?.tips?.[i] ? (
                      <>
                        <Prose text={tip} only="en" />
                        <Prose text={he.tips[i]} only="he" />
                      </>
                    ) : (
                      <Prose text={tip} />
                    )}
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
                      <Icon name="chevron" className="he-flip h-4 w-4 shrink-0 text-subtle transition-transform group-open:rotate-90" />
                      <Dual en={x.problem} he={he?.troubleshoot?.[i]?.problem} />
                    </summary>
                    <div className="px-4 pb-3 ps-10">
                      {he?.troubleshoot?.[i]?.fix ? (
                        <>
                          <Prose text={x.fix} only="en" />
                          <Prose text={he.troubleshoot[i].fix} only="he" />
                        </>
                      ) : (
                        <Prose text={x.fix} />
                      )}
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
                  <TutorialRow key={r.slug} t={r} he={TUTORIALS_HE[r.slug]} />
                ))}
              </div>
            </section>
          )}

          <nav className="grid grid-cols-2 gap-2 border-t border-line pt-4">
            {prev ? (
              <FastLink href={tutorialHref(prev)} className="group rounded-xl border border-line p-3 hover:border-accent/50 hover:bg-raised active:scale-[0.99]">
                {/* In Hebrew the page reads right to left, so the previous tutorial is on the right. */}
                <Dual className="text-xs text-subtle" en="← Previous" he="→ הקודם" />
                <Dual className="mt-0.5 line-clamp-2 block text-sm font-semibold text-fg" en={prev.title} he={heOf(prev.slug)} />
              </FastLink>
            ) : (
              <span />
            )}
            {next && (
              <FastLink href={tutorialHref(next)} className="group rounded-xl border border-line p-3 text-end hover:border-accent/50 hover:bg-raised active:scale-[0.99]">
                <Dual className="text-xs text-subtle" en="Next →" he="הבא ←" />
                <Dual className="mt-0.5 line-clamp-2 block text-sm font-semibold text-fg" en={next.title} he={heOf(next.slug)} />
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
                <span className="w-4 shrink-0 text-end font-semibold tabular-nums text-subtle">{i + 1}</span>
                <Dual className="min-w-0" en={s.title} he={he?.steps?.[i]?.title} />
              </a>
            ))}
          </div>
        </aside>
      </div>
    </article>
  );
}
