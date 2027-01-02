import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/onshape/panel/comments/page.tsx, PanelComments.tsx (+ Add comment, version line,
// sections, filters), PanelSnip.tsx (Win+Shift+S then Ctrl+V), PanelHome.tsx (Comment tile, open
// count), src/components/review/Comments.tsx (StatusMenu, Send back), src/lib/reviews/comments.ts
// (who ticks / approves, errors).
export default tutorial({
  slug: "panel-comments",
  category: "onshape",
  title: "Comment on the design from inside Onshape",
  summary:
    "Write a comment on a system right from the OrbitBOM panel while you look at the CAD in Onshape, with a snip of the model, and answer or tick off the comments already there.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "comment in onshape",
    "panel comment",
    "snip",
    "screenshot",
    "snip the model",
    "win shift s",
    "paste picture",
    "draw on it",
    "feedback on cad",
    "review comment",
    "open comments",
    "to check",
  ],
  help: ["/onshape/panel/comments"],
  intro: `The panel's **Comments** page is for writing and answering comments while the model is open in Onshape next to it. It has no 3D view of its own: the comments are the same ones the CAD page shows, so anything written here is seen there too (see [Comment on the CAD](/tutorials/cad/cad-comments)).`,
  steps: [
    {
      title: "Open Comment in the panel",
      body: `In a linked assembly or Part Studio, open the **OrbitBOM** panel and press **Comments**. The orange number beside it is how many are still open there.`,
      video: "panel-comments/1",
      shot: "onshape: a linked system's panel home with open comments (orange badge on Comments); press Comments; the Comments page opens (Comments and the system name, a back arrow); end there.",
    },
    {
      title: "Write what should change",
      body: `Press **+ Add comment** and type in **What should change?**. On the whole robot's main assembly, first pick where it goes (**Whole robot** or a system).

On a system's Final, a line says which Onshape version the comment goes on (*On Onshape version V12*). **Newer than the BOM** means the design has moved on since the last Update BOM; that's fine.`,
      video: "panel-comments/2",
      shot: `onshape: on the panel's Comments page press + Add comment; wait for the "On Onshape version …" line; type "Arm hits the bumper at full travel" in What should change?; end there.`,
    },
    {
      title: "Add a snip of the model",
      body: `A picture says more than words. Press \`Win Shift S\` (on a Mac \`Cmd Ctrl Shift 4\`) and drag over the part of Onshape to show, then click the panel and press \`Ctrl V\` (\`Cmd V\` on a Mac). You can also drop a picture on the **📷 Snip the model** box or press **or pick a picture**.

Press **Draw on it** to circle or mark the problem, then **Confirm**. **Remove snip** takes it off.`,
      video: "panel-comments/3",
      shot: "onshape: with the comment form open, press Win+Shift+S, drag a rectangle over the model, click the panel and press Ctrl+V; the snip appears; press Draw on it, draw a circle with the pen, press Confirm; end on the snip in the form. If the recorder can't use Win+Shift+S, use 'or pick a picture' with a prepared screenshot of the model.",
    },
    {
      title: "Pick the part and add it",
      body: `If the comment is about one part, pick it in the list under the snip (it says **Not about one part** until you do). Press **Add comment**. It shows in the list below at once, and on the CAD page.`,
      video: "panel-comments/4",
      shot: "onshape: Tutorial Demo document only. In the comment form pick a part in the part list, press Add comment; the comment appears in its system's section. On the live team document, end with the pointer on Add comment, then press Cancel.",
    },
    {
      title: "Read, answer and tick off comments",
      body: `Comments are grouped by system, the whole robot first. Each group shows **N open** and **N to check**; done ones fold under **Done**. Use the two filter buttons to show one state or one Design Review.

Tap a comment's text to open it and reply. Press **On it** beside its status to take it, then **✓ Done** when it's fixed (it goes to **To check** for a mentor), or tap the status pill to pick any status: the CAD Team and the comment's author can; a mentor sets **Done** or sends it back with a reason.

Press a comment's part tag to see its system in 3D right in the panel, with the exact edge, face or corner it's about highlighted.`,
      video: "panel-comments/5",
      shot: "onshape: the panel's Comments page with several comments; open the state filter and pick To check, then All again; tap one comment's text so its window opens; close it; tap a status pill to show its choices and press Esc; end there (don't pick a status unless it's the Tutorial Demo robot).",
    },
  ],
  tips: [
    "Comments on a **Basepart** go on the Basepart model and aren't tied to an Onshape version.",
    "For comments pinned to a face or edge in 3D, write them on the CAD page instead: **CAD page** on the panel opens it in a new tab.",
    "Admins can **Start DR** / **Finish DR** from here too, like on the CAD page. See [Design Reviews](/tutorials/cad/design-reviews).",
  ],
  troubleshoot: [
    {
      problem: "**Add comment** stays on *Finding the Onshape version…*",
      fix: "The panel is asking which Onshape version you're on. Give it a few seconds; if it never ends, press the back arrow and open Comments again.",
    },
    {
      problem: "“That picture couldn't be read.”",
      fix: "Paste a normal screenshot (PNG or JPG). Take the snip again with `Win Shift S` and press `Ctrl V` with the panel clicked first.",
    },
    {
      problem: "“Only the CAD Team or its author changes a comment's status.”",
      fix: "Build Team members can write and reply to any comment, but only change the status of their own.",
    },
    {
      problem: "“That system is gone. Reopen the panel.”",
      fix: "The system was deleted or unlinked in OrbitParts. Close the panel and open it again from the assembly.",
    },
  ],
  related: ["cad-comments", "cad-comment-states", "design-reviews"],
});
