import type { Tutorial } from "./types";

// Links into the Tutorials pages, kept apart from the tutorials themselves so the top bar can
// build them without loading every tutorial's text.
export const tutorialHref = (t: Pick<Tutorial, "slug" | "category">, step?: number) => `/tutorials/${t.category}/${t.slug}${step ? `#step-${step}` : ""}`;

// "/robots/{robot}/fab" for the robot the member is on; null when it needs one and there's none.
export function fillHref(href: string, robotId: string | null) {
  if (!href.includes("{robot}")) return href;
  return robotId ? href.replaceAll("{robot}", robotId) : null;
}
