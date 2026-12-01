import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/ai-logs/page.tsx (rows: AI name / RULE tag, tool, summary, inventory
// changes, "in AI review", member and time, Reverted; open row: field old → new),
// RevertLogButton.tsx (Edit mode only, confirm text), actions.ts (revertLog needs manage).
export default tutorial({
  slug: "ai-logs",
  category: "team",
  title: "Check what Claude changed: AI logs",
  summary:
    "AI logs lists every change a member's Claude or Suggest setup made, part by part. Admins can revert a whole run with one button.",
  who: ["everyone", "admin"],
  minutes: 2,
  keywords: [
    "ai logs",
    "ai log",
    "claude changes",
    "what did claude do",
    "changes made by claude",
    "ai changes",
    "suggest setup",
    "revert ai",
    "revert claude",
    "undo claude",
    "undo ai",
    "mcp log",
    "rule",
  ],
  open: { href: "/ai-logs", label: "Open AI logs" },
  help: ["/ai-logs"],
  steps: [
    {
      title: "Open AI logs",
      body: `In the left panel, press **AI logs** (under AI review). Each row is one run: one request a member's Claude applied, or one **Suggest setup**. The newest is on top.`,
      video: "ai-logs/1",
      shot: "PC. Open ☰ → AI logs; the list of runs shows, newest first.",
    },
    {
      title: "Read a row",
      body: `From left to right:

- the tag: the AI's own name (for example *Claude Opus 5.5*), or **RULE** for Suggest setup;
- the tool it used and a short summary;
- how many **inventory changes** it made, and how many parts still wait **in AI review**;
- who asked, and when;
- **Revert change**, or **Reverted** once it's been taken back.`,
      video: "ai-logs/2",
      shot: "PC. AI logs: zoom along one row from its blue AI-name tag to the member name and time; then point at a RULE row and a Reverted row.",
    },
    {
      title: "See every change",
      body: `Tap a row to open it. Each part is listed with its robot and system, and each field with its old value crossed out → the new one (Material, Process 1, Status, Quantity…). Inventory items show under **Inventory ›** their category.`,
      video: "ai-logs/3",
      shot: "PC. Click a row to open it: show a part with Material: (crossed out) none → 6061 Aluminum, then an inventory item's line; click the row again to fold it.",
    },
    {
      title: "Revert a run (admins)",
      body: `In **Edit** mode, **Revert change** puts back everything that run changed, in parts and inventory. It asks first; fields someone edited again since are kept. The row then says **Reverted**.`,
      video: "ai-logs/4",
      shot: "PC. As an admin in Edit, click Revert change on a row; the Revert …? window shows its text; click Revert; the row's button turns into Reverted.",
    },
  ],
  tips: [
    "Parts Claude set up also wait in **AI review** for their designer to approve or reject, so a wrong suggestion can be caught there before anyone works from it.",
    "Not an admin? Ask the Claude that made the change to undo it, or tell an admin which row to revert.",
  ],
  troubleshoot: [
    {
      problem: "There's no Revert change button",
      fix: "Only admins in **Edit** mode can revert, and a row that was already reverted says **Reverted** instead.",
    },
    {
      problem: "“Nothing yet.”",
      fix: "No one's Claude has changed anything yet, and no Suggest setup has run.",
    },
    {
      problem: "“That didn't go through. Try again.”",
      fix: "The connection dropped while reverting. Reload the page: if the row doesn't say **Reverted**, press **Revert change** again.",
    },
  ],
  related: ["use-from-claude", "undo-and-recent-actions"],
});
