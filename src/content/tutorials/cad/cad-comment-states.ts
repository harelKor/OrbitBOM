import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/review/Comments.tsx (StatusMenu, "✓ Done", Send back), ReviewScreen.tsx
// ("To check · waiting for you"), src/lib/reviews/status.ts (Open / On it / To check / Done, filter
// labels), src/lib/reviews/comments.ts (canTick = sync or mentor, canApprove = Edit or mentor,
// errors), src/components/versions/CommitWindow.tsx (Open comments, tick → To check).
export default tutorial({
  slug: "cad-comment-states",
  category: "cad",
  title: "Work through comments: On it, To check, Done",
  summary:
    "Take a comment, fix it in Onshape, send it To check, and let a mentor approve it as Done or send it back with a reason.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: [
    "comment status",
    "on it",
    "to check",
    "done",
    "approve comment",
    "mentor",
    "tick comment",
    "close comment",
    "resolve",
    "send back",
    "reject",
    "waiting for you",
  ],
  intro: `Every comment has a status:

- **Open**: nobody has taken it yet.
- **On it**: someone is fixing it.
- **To check**: fixed, ready for a mentor to check.
- **Done**: a mentor approved it.

The CAD Team and a comment's author move it between Open, On it and To check. Only a **mentor** (or an admin in Edit) sets **Done** or sends it back.`,
  steps: [
    {
      title: "Take a comment: On it",
      body: `Tap the comment's status pill and pick **On it**. The comment shows *your name is on it*, so nobody else starts the same fix.`,
      video: "cad-comment-states/1",
      shot: "PC. Demo robot CAD page, an Open comment: click its status pill, pick On it; the card shows Demo CAD is on it.",
    },
    {
      title: "Fixed it? Send it To check",
      body: `After fixing it in Onshape, set the pill to **To check**.

Even faster: when you commit the fix with **Update BOM**, the Commit window lists the **Open comments**: tick the ones this version fixes and they go **To check** together.`,
      video: "cad-comment-states/2",
      shot: "PC. Click an On it comment's status pill and pick To check; it moves to the To check box. Then open the demo system's Commit window (N changes waiting chip) and point at the Open comments list with its ticks; close without committing.",
    },
    {
      title: "Mentors: approve or send back",
      body: `Mentors see **To check · waiting for you** under the comments. Look at the fix in 3D (tap a newer version in the version tree if it isn't on the BOM yet), then:

- press **✓ Done** to approve it, or
- tap the pill and pick an earlier status: write *why isn't it done yet?* and press **Send back**. The reason is added to the thread.`,
      video: "cad-comment-states/3",
      shot: "PC. Signed in as a mentor on the demo robot: point at To check · waiting for you; press ✓ Done on one comment; on another, open its pill, pick On it, type a reason and press Send back.",
    },
    {
      title: "See what's left",
      body: `The funnel above the comments filters by status: **Open + On it** (the default), **Open**, **On it**, **To check**, **Done** or **All**. Each system band shows how many are open.`,
      video: "cad-comment-states/4",
      shot: "PC. Demo robot CAD page: open the comments funnel, pick To check, then Done, then back to Open + On it.",
    },
  ],
  tips: [
    "Build Team members can comment and reply anywhere, and move their own comments along.",
    "Once a comment has left **Open**, only an admin can delete it, so the history stays. Finish it as **Done** instead.",
  ],
  troubleshoot: [
    {
      problem: "“Only a mentor sets a comment Done or takes it back.”",
      fix: "Ask a mentor to approve it. Admins can also do it in **Edit** mode.",
    },
    {
      problem: "“Write why it isn't done yet.”",
      fix: "Sending a To check comment back needs a short reason, so whoever fixed it knows what's missing.",
    },
    {
      problem: "“Someone changed it just now. Look again.”",
      fix: "A teammate changed the same comment a moment before you. Read its new status, then pick again if needed.",
    },
  ],
  related: ["cad-comments", "design-reviews", "sync-system"],
});
