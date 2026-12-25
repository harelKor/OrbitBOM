import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/fab/ShopFab.tsx (Work | Plan), src/components/fab/work/ (WorkView.tsx: the
// machine buttons, Being made / Up next / Free to take, WhereTo, PutAwayWindow; JobPage.tsx: Start,
// Take, Finish; PartJobRow.tsx: Drawing, − / +, Report a problem), src/lib/fab/finish.ts.
export default tutorial({
  slug: "work-at-a-machine",
  category: "fab",
  title: "Make a job at your machine",
  summary: "Shop Fab's Work view shows what's at your machine now and what's next. Open a job for its drawings and files, count the pieces, press Finish, and it tells you where the parts go.",
  who: ["build"],
  minutes: 2,
  keywords: ["work view", "my jobs", "what do i make now", "what's next", "start a job", "take a job", "finish a job", "free to take", "put parts away", "end of day", "in process box", "report a problem", "part broke"],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["/robots/*/fab?job"],
  intro: "**Work** is for whoever stands at a machine. **Plan**, beside it, is the whole queue: see [Make a batch on Shop Fab](/tutorials/fab/shop-fab-batches).",
  steps: [
    {
      title: "Pick your machine",
      body: `The buttons at the top are the machines, with how many jobs each has. The phone remembers yours.

- **Being made**: someone is on it.
- **Up next**: handed out, not started.
- **Free to take**: nobody has it.
- **On the way here**: still at another machine or waiting for QA.`,
    },
    {
      title: "Open a job and start it",
      body: "Read the drawings first: each part has a **Drawing** button. **Find the material** shows where the stock is. Then press **Start**, or **Take** when nobody has the job: it gets your name. Leave out a part you don't want with the check beside it.",
    },
    {
      title: "Count, then Finish",
      body: `Tap **+** for each piece, or tap the number to type it. When the job is done press **Finish** and answer one question: do the parts still need cleaning up?

Then it says where to put them: the **Ready for QA** drawer of their system, the **Post Process** box, or the **In Process** box when another machine is next.`,
    },
    {
      title: "End of the day",
      body: "**End of day: put parts away** lists everything half made by system, so each part goes from the boxes to its system's drawer. Tick them off as you go.",
    },
  ],
  tips: ["Something broke, or the drawing isn't clear? **Report a problem** on the part writes it in the part's note, where the CAD Team sees it.", "The screen stays on while a job is open.", "**Plan → Machine stickers** prints a QR code for each machine: scan it and Shop Fab opens there."],
  troubleshoot: [{ problem: "I pressed Finish too early", fix: "Press **Undo** at the top of the page: the whole job comes back as it was." }],
  related: ["shop-fab-batches", "count-parts-made"],
});
