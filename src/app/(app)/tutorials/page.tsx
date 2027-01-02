import { HelpSearch } from "@/components/tutorials/HelpSearch";
import { TUTORIALS_HE } from "@/content/tutorials/he";
import { Dual } from "@/components/tutorials/Dual";
import { PromoVideo } from "@/components/tutorials/PromoVideo";
import { TutorialRow } from "@/components/tutorials/parts";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { requireMember } from "@/lib/auth";
import { getMode } from "@/lib/mode";
import { CATEGORIES, PROMO, tutorialBySlug, tutorialHref, tutorialsIn, videoOf } from "@/lib/tutorials";
import { FOR_YOU, splitForYou } from "@/lib/tutorials/forYou";

export const metadata = { title: "Tutorials · OrbitParts" };

// The Tutorials home: ask a question, start with what your team uses most (Harel, 2027-01-02) or the
// basics, or pick a category; topics that are all another team's come last. Everything here
// is from the bundled tutorials (src/content/tutorials), so the page reads nothing.
export default async function TutorialsPage() {
  await requireMember();
  const film = videoOf(PROMO);
  const mode = await getMode();
  const start = tutorialsIn("start").slice(0, 4);
  const forYou = FOR_YOU[mode].flatMap((slug) => tutorialBySlug(slug) ?? []);
  const topics = CATEGORIES.map((c) => ({ c, ...splitForYou(tutorialsIn(c.id), mode) })).sort((a, b) => Number(!a.yours.length) - Number(!b.yours.length));

  return (
    <div className="space-y-8">
      <header className="space-y-3">
        <h1 className="display text-3xl text-accent md:text-4xl dark:text-[#8aa0ff]">Tutorials</h1>
        <p className="max-w-2xl text-fg-2">
          How to use every part of OrbitParts, step by step, with short videos. Stuck on a page? Press the <span className="inline-flex h-5 w-5 translate-y-0.5 items-center justify-center rounded border border-line-strong bg-raised text-xs font-bold">?</span> in the top bar for its tutorial, or ask the search box at the top of any page.
        </p>
        <HelpSearch />
      </header>

      {film && <PromoVideo id={film.id} />}

      {forYou.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold text-fg">For you</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {forYou.map((t) => (
              <TutorialRow key={t.slug} t={t} he={TUTORIALS_HE[t.slug]} />
            ))}
          </div>
        </section>
      )}

      {start.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold text-fg">New here? Start with these</h2>
          <div className="grid gap-2 md:grid-cols-2">
            {start.map((t) => (
              <TutorialRow key={t.slug} t={t} he={TUTORIALS_HE[t.slug]} />
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold text-fg">Browse by topic</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {topics.map(({ c, yours, others }) => {
            const list = [...yours, ...others];
            return (
              <div key={c.id} className="flex flex-col rounded-2xl border border-line bg-surface p-4 shadow-[0_1px_2px_rgba(17,19,24,0.06)]">
                <FastLink href={`/tutorials/${c.id}`} className="group flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
                    <Icon name={c.icon} className="h-5 w-5" />
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-fg group-hover:text-accent dark:group-hover:text-[#8aa0ff]">{c.title}</span>
                    <span className="mt-0.5 block text-sm text-muted">{c.blurb}</span>
                  </span>
                </FastLink>
                {list.length > 0 && (
                  <ul className="mt-3 space-y-0.5 border-t border-line pt-2 text-sm">
                    {list.slice(0, 4).map((t) => (
                      <li key={t.slug}>
                        <FastLink href={tutorialHref(t)} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-fg-2 hover:bg-raised hover:text-fg pointer-coarse:min-h-9">
                          <Icon name="book" className="h-3.5 w-3.5 shrink-0 text-subtle" />
                          <Dual className="truncate" en={t.title} he={TUTORIALS_HE[t.slug]?.title} />
                        </FastLink>
                      </li>
                    ))}
                  </ul>
                )}
                <FastLink href={`/tutorials/${c.id}`} className="mt-auto flex items-center gap-1 pt-2 text-sm font-medium text-accent hover:underline dark:text-[#8aa0ff]">
                  {list.length ? `All ${list.length} tutorials` : "Coming soon"}
                  <Icon name="arrow" className="h-3.5 w-3.5" />
                </FastLink>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
