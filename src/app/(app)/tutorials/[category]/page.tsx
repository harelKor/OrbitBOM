import { notFound } from "next/navigation";
import { TUTORIALS_HE } from "@/content/tutorials/he";
import { TutorialRow } from "@/components/tutorials/parts";
import { Icon } from "@/components/ui/Icon";
import { requireMember } from "@/lib/auth";
import { getMode } from "@/lib/mode";
import { categoryById, tutorialsIn } from "@/lib/tutorials";
import { splitForYou } from "@/lib/tutorials/forYou";

export const metadata = { title: "Tutorials · OrbitParts" };

// One category's tutorials, in reading order: the member's team's first, the other team's under them.
export default async function TutorialCategoryPage({ params }: { params: Promise<{ category: string }> }) {
  await requireMember();
  const cat = categoryById((await params).category);
  if (!cat) notFound();
  const list = tutorialsIn(cat.id);
  const { yours, others } = splitForYou(list, await getMode());

  return (
    <div className="space-y-5">
      <header className="flex items-start gap-3">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-white shadow-sm">
          <Icon name={cat.icon} className="h-6 w-6" />
        </span>
        <div className="min-w-0">
          <h1 className="display text-3xl leading-tight text-accent dark:text-[#8aa0ff]">{cat.title}</h1>
          <p className="mt-1 text-fg-2">{cat.blurb}</p>
        </div>
      </header>
      {list.length ? (
        <>
          {yours.length > 0 && (
            <div className="grid gap-2">
              {yours.map((t) => (
                <TutorialRow key={t.slug} t={t} he={TUTORIALS_HE[t.slug]} />
              ))}
            </div>
          )}
          {others.length > 0 && (
            <section>
              <h2 className="mb-2 text-sm font-semibold text-muted">For other teams</h2>
              <div className="grid gap-2">
                {others.map((t) => (
                  <TutorialRow key={t.slug} t={t} he={TUTORIALS_HE[t.slug]} showWho />
                ))}
              </div>
            </section>
          )}
        </>
      ) : (
        <div className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">These tutorials are being written.</div>
      )}
    </div>
  );
}
