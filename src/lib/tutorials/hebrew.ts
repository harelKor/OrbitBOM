import type { Tutorial, TutorialHe } from "./types";

// The tutorials' Hebrew copies (`src/content/tutorials/**/<slug>.he.ts`), by slug.
export type HebrewTutorials = Record<string, TutorialHe>;

// The tutorial with its Hebrew in place of the English, field by field: anything the Hebrew copy
// leaves out stays English.
export function inHebrew(t: Tutorial, he: TutorialHe | undefined): Tutorial {
  if (!he) return t;
  return {
    ...t,
    title: he.title ?? t.title,
    summary: he.summary ?? t.summary,
    intro: he.intro ?? t.intro,
    steps: t.steps.map((s, i) => ({ ...s, title: he.steps?.[i]?.title ?? s.title, body: he.steps?.[i]?.body ?? s.body })),
    tips: t.tips?.map((x, i) => he.tips?.[i] ?? x),
    troubleshoot: t.troubleshoot?.map((x, i) => ({ problem: he.troubleshoot?.[i]?.problem ?? x.problem, fix: he.troubleshoot?.[i]?.fix ?? x.fix })),
  };
}

let loaded: HebrewTutorials | null = null;
let loading: Promise<HebrewTutorials> | null = null;
// Its own chunk, fetched only by browsers in Hebrew mode (like the word list).
export function loadHebrewTutorials() {
  loading ??= import("@/content/tutorials/he").then((m) => (loaded = m.TUTORIALS_HE));
  return loading;
}
export const hebrewTutorialsNow = () => loaded;
