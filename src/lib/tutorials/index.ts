import { CATEGORIES } from "@/content/tutorials/categories";
import { TUTORIALS } from "@/content/tutorials";
import VIDEOS from "@/content/tutorials/videos.json";
import type { CategoryId } from "./types";
export { fillHref, tutorialHref } from "./links";

export { CATEGORIES, TUTORIALS };

// The recorded clips (written by `npm run tutorials:upload`): id → width, height, seconds. A step
// names its clip before it's recorded; only listed ones are shown.
export type VideoInfo = { w: number; h: number; s?: number };
export const VIDEOS_BY_ID: Record<string, VideoInfo> = VIDEOS as Record<string, VideoInfo>;
export const videoOf = (id: string | undefined): (VideoInfo & { id: string }) | null => (id && VIDEOS_BY_ID[id] ? { id, ...VIDEOS_BY_ID[id] } : null);

// The film at the top of the Tutorials home (scripts/tutorials/out/promo/). A new cut gets a new number:
// browsers keep the old file.
export const PROMO = "promo/1";

const bySlug = new Map(TUTORIALS.map((t) => [t.slug, t]));
export const tutorialBySlug = (slug: string) => bySlug.get(slug) ?? null;
export const categoryById = (id: string) => CATEGORIES.find((c) => c.id === id) ?? null;
export const tutorialsIn = (id: CategoryId) => TUTORIALS.filter((t) => t.category === id);

// The tutorial before and after this one in reading order (across categories), for the page's
// Previous / Next.
export function neighbours(slug: string) {
  const i = TUTORIALS.findIndex((t) => t.slug === slug);
  return { prev: i > 0 ? TUTORIALS[i - 1] : null, next: i >= 0 && i < TUTORIALS.length - 1 ? TUTORIALS[i + 1] : null };
}
