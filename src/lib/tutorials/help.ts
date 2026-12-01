import { can, type Mode } from "@/components/shell/mode";
import type { IconName } from "@/components/ui/Icon";
import { FEATURES } from "@/content/tutorials/features";
import { TUTORIALS, categoryById, fillHref, tutorialHref } from "./index";
import { featureIndex, search, tutorialIndex } from "./search";
import { makeTopics } from "./topics";

// Everything the top bar's help needs, in one module the browser loads only when it's first
// wanted (the "?" or a search), so the tutorials' text isn't in every page's download.
export const topics = makeTopics(TUTORIALS);

let tIndex: ReturnType<typeof tutorialIndex> | null = null;
let fIndex: ReturnType<typeof featureIndex> | null = null;

export function searchTutorials(q: string, limit = 3) {
  tIndex ??= tutorialIndex(TUTORIALS);
  const hits = search(tIndex, q, limit);
  // Only answers close to the best one: a weak fourth match is noise in a dropdown.
  const top = hits[0]?.score ?? 0;
  return hits.filter((h) => h.score >= Math.max(6, top * 0.4));
}

export function searchFeatures(q: string, limit = 4) {
  fIndex ??= featureIndex(FEATURES);
  const hits = search(fIndex, q, limit);
  const top = hits[0]?.score ?? 0;
  return hits.filter((h) => h.score >= Math.max(6, top * 0.5));
}

// The top bar search's two help sections, ready to draw: pages the member's mode can use (with
// the robot filled in) and tutorials (opening at the step that matched).
export type HelpResult = { key: string; title: string; sub: string; href: string; icon: IconName };

export function helpResults(q: string, mode: Mode, robotId: string | null): { pages: HelpResult[]; tutorials: HelpResult[] } {
  const pages = searchFeatures(q, 6)
    .map(({ item }) => ({ item, href: fillHref(item.href, robotId) }))
    .filter(({ item, href }) => href && (!item.cap || can(mode, item.cap)))
    .slice(0, 4)
    .map(({ item, href }) => ({ key: `page:${item.href}`, title: item.title, sub: "Go to the page", href: href!, icon: item.icon }));
  const tutorials = searchTutorials(q).map(({ item, section }) => {
    const step = section === null ? null : item.steps[section];
    return {
      key: `tutorial:${item.slug}`,
      title: item.title,
      sub: step ? `Step ${section! + 1}: ${step.title}` : item.summary,
      href: tutorialHref(item, section === null ? undefined : section + 1),
      icon: (categoryById(item.category)?.icon ?? "book") as IconName,
    };
  });
  return { pages, tutorials };
}
