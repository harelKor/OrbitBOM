// The Tutorials section's content model (plan/tutorials.md). Tutorials are code, not database rows:
// no reads, no egress, and tests can check every link, page and video they name.

// Who a tutorial is for, shown as chips. Matches the modes in `src/components/shell/mode.ts`:
// "everyone" = any approved member, "build" / "cad" = that team (admins can do both), "admin" =
// Edit mode only.
export type Audience = "everyone" | "build" | "cad" | "admin";

export type CategoryId = "start" | "bom" | "onshape" | "cad" | "fab" | "orders" | "inventory" | "assembly" | "team";

// Where "Open this page" goes. `{robot}` is the robot the shell points at (the left panel's), so
// "/robots/{robot}/fab" opens Shop Fab of the robot the member is working on.
export type PageLink = { href: string; label?: string };

export type Step = {
  title: string;
  // Short paragraphs in a small Markdown subset (`src/components/tutorials/Prose.tsx`): blank
  // lines between paragraphs, "- " lists, "1. " lists, **bold** for buttons and names on screen,
  // *italic*, `Ctrl K` for keys, [text](/tutorials/…) links, "> " for a note.
  body: string;
  // A clip id, "<slug>/<n>" (scripts/tutorials/record/<slug>.ts records it). Shown only once the
  // clip is in `src/content/tutorials/videos.json` (written by the upload script), so a tutorial
  // can name its clips before they're recorded.
  video?: string;
  // What the clip shows, for whoever records it (never on screen): where it starts, what's clicked
  // or typed, where it ends, PC or phone. "onshape:" first = recorded inside Onshape by hand or by
  // a Claude in Chrome prompt (scripts/tutorials/onshape-prompts/), not by the local harness.
  shot?: string;
  // A picture in /public/tutorials (for what can't be a clip).
  still?: string;
  // Phone-sized clip or picture (laid out narrower).
  phone?: boolean;
};

export type Tutorial = {
  slug: string; // unique across all tutorials, kebab-case
  category: CategoryId;
  title: string; // a task in plain words: "Link and sync a system from Onshape"
  summary: string; // one or two sentences: what it is and why you'd use it (the ? popup shows it)
  who: Audience[];
  // Words and phrases people would type to find this ("sync", "pull from onshape", "update bom").
  // The title, summary and step titles are searched too; these add what they don't say.
  keywords: string[];
  open?: PageLink; // the page the tutorial is about
  // Where the top bar's "?" opens this tutorial (`src/lib/tutorials/topics.ts`):
  // - page patterns: "/robots/*/fab" (* = one part of the path, ** = the rest), optionally with a
  //   query the URL must have: "/robots/*/fab?machine=laser", "/inventory?view";
  // - windows: "window:part" etc. (a window that calls `useHelpTopic("part")` while open).
  // The most specific match wins; on a tie, the tutorial that comes first in reading order.
  help?: string[];
  minutes?: number; // reading time, rough
  intro?: string; // Prose before the steps
  steps: Step[];
  tips?: string[]; // Prose each
  troubleshoot?: { problem: string; fix: string }[];
  related?: string[]; // slugs
};

export type Category = {
  id: CategoryId;
  title: string;
  blurb: string; // one line under the title
  icon: import("@/components/ui/Icon").IconName;
};

// A page or feature the top bar's search jumps to ("Pages & features").
export type Feature = {
  title: string;
  href: string; // may hold {robot}
  icon: import("@/components/ui/Icon").IconName;
  keywords: string[];
  // Hidden when the member's mode can't use it (Settings is manage only).
  cap?: import("@/components/shell/mode").Capability;
  playing?: true; // only while the robot is in the Playing phase, as the page itself
};

export const tutorial = (t: Tutorial) => t;

// A tutorial's Hebrew copy, for Hebrew mode (Harel, 2026-12-20): `<slug>.he.ts` beside the
// English file, the same fields in the same order (steps, tips and problems one for one). A field
// left out shows in English. Kept apart from the English so it's its own download, fetched only by
// browsers in Hebrew mode. Write it in the voice and glossary of `src/config/hebrew.ts`, with
// buttons and statuses named as the Hebrew screens show them.
export type TutorialHe = {
  slug: string;
  title?: string;
  summary?: string;
  // Hebrew search words, added to the English ones in Hebrew mode.
  keywords?: string[];
  open?: string; // the "Open this page" button's label

  intro?: string;
  steps?: { title?: string; body?: string }[];
  tips?: string[];
  troubleshoot?: { problem: string; fix: string }[];
};

export const hebrew = (t: TutorialHe) => t;
