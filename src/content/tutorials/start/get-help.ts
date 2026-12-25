import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/tutorials/HelpButton.tsx ("?" button and key), HelpWindow.tsx,
// HelpSearch.tsx, TutorialArticle.tsx (Related tutorials, Previous / Next, In this tutorial),
// src/app/(app)/tutorials/ (pages), src/components/shell/SearchDropdown.tsx (Pages & features, Tutorials),
// src/lib/tutorials/search.ts (plain questions, typos), LeftNav.tsx (Tutorials link).
export default tutorial({
  slug: "get-help",
  category: "start",
  title: "Get help: tutorials, the ? button and search",
  summary:
    "Three ways to find out how something works: the ? in the top bar for the page you're on, a question typed in the search box, and the Tutorials pages.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "help",
    "tutorials",
    "question",
    "manual",
    "instructions",
    "learn",
    "explain",
    "video",
    "videos",
    "question mark",
    "help button",
    "stuck",
    "documentation",
    "docs",
    "how do i use the app",
    "how to use the tutorials",
  ],
  open: { href: "/tutorials", label: "Open Tutorials" },
  help: ["/tutorials/**"],
  steps: [
    {
      title: "Press ? for the page you're on",
      body: `The **?** button in the top bar (or the \`?\` key on a keyboard) opens the help for what's on your screen: the page's tutorial, or the open window's if a window is open.

It shows what the page is for, who can use it, a short video and the steps. Tap anywhere on it to open the full tutorial.`,
      video: "get-help/1",
      shot: "Phone. On Shop Fab, tap ? in the top bar; the help window slides up with Work and plan on Shop Fab; tap the card so the full tutorial opens.",
      phone: true,
    },
    {
      title: "Ask the search box a question",
      body: `Type a plain question in the top bar's search, like *how do I sync a system from Onshape* or *where do I download the dxf*. Above the parts and inventory items you get:

- **Pages & features**: pages that match, like *Order list* or *Shop Fab*. Tap one to go there.
- **Tutorials**: the tutorials that answer it, opened at the step that matches.

Small typos are fine.`,
      video: "get-help/2",
      shot: "PC. Click the top bar search, type “how do i make a batch for the laser” slowly; the dropdown shows Pages & features (Shop Fab) and Tutorials; press ↓ to the tutorial and Enter; it opens at its step.",
    },
    {
      title: "Browse the Tutorials pages",
      body: `**Tutorials** is at the bottom of the left panel. It has its own search box, a **New here? Start with these** list, and every topic (BOM, Onshape, To Fab, Orders, Inventory…).

Each tutorial has numbered steps with short videos, tips, and **If something goes wrong** answers for common error messages.`,
      video: "get-help/3",
      shot: "PC. Click Tutorials in the left panel; scroll past New here? Start with these and Browse by topic; click Making parts (To Fab), then a tutorial.",
    },
    {
      title: "Move around a tutorial",
      body: `Inside a tutorial, **In this tutorial** jumps to a step, **Related tutorials** suggests what to read next, and **← Previous** / **Next →** walk through the topic in order. The blue button at the top (like **Open Shop Fab**) takes you straight to the page it's about, for the robot you're working on.`,
      video: "get-help/4",
      shot: "PC. In a tutorial, click a step under In this tutorial, scroll to Related tutorials, then click Next →.",
    },
  ],
  tips: [
    "On a phone in the shop, the ? button is the fastest way: it already knows which page you're on.",
    "Something missing or wrong in a tutorial? Tell an admin, so it gets fixed for everyone.",
  ],
  troubleshoot: [
    {
      problem: "“Nothing on the BOM, the shelf or in the tutorials matches …”",
      fix: "Use fewer words: the thing you want to do (*count parts*, *order list*, *undo*), not a whole sentence. Or open **Tutorials** and browse the topic.",
    },
    {
      problem: "A video doesn't play",
      fix: "Some steps don't have their video yet; the text says everything the video shows. On a slow connection, wait a moment and tap it again.",
    },
  ],
  related: ["app-tour", "search-and-shortcuts"],
});
