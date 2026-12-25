import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/review/Comments.tsx (AddCommentDialog "Add a comment", comment card, ⋯
// menu, replies, CommentBubble), ReviewScreen.tsx (anchor picks, Snip, comments column, tags
// checkbox), Snip.tsx, src/components/viewer/pins.ts and anchors.ts, viewState.ts (the view kept
// with a comment), src/lib/reviews/comments.ts (who edits / deletes, errors).
export default tutorial({
  slug: "cad-comments",
  category: "cad",
  title: "Comment on the CAD",
  summary:
    "Point at the exact face, edge or corner that needs a change, write what's wrong, add a snip, and talk it through in replies. Anyone on the team can comment.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "comment",
    "comment on a part",
    "comment on part",
    "add comment",
    "write comment",
    "feedback",
    "cad feedback",
    "anchor",
    "pin",
    "tag",
    "bubble",
    "snip",
    "screenshot",
    "reply",
    "edit comment",
    "delete comment",
    "author's view",
  ],
  help: ["window:comment"],
  intro: `Comments are how the team talks about the design. Each one keeps the exact spot it's about and the view it was written from, so whoever opens it sees what you saw.`,
  steps: [
    {
      title: "Press + Add comment",
      body: `On the CAD page press **+ Add comment** (left panel on a PC, bottom of the screen on a phone). The **Add a comment** window floats over the 3D view, so you can keep turning and picking while it's open.

In the way? Press its title to make it small, and again to bring it back with what you wrote. On a PC drag its bottom right corner to resize it; on a phone drag its title up or down.`,
      video: "cad-comments/1",
      shot: "PC. Demo robot CAD page: press + Add comment; the Add a comment window floats over the 3D view; turn the robot a little behind it.",
    },
    {
      title: "Pick the spot it's about",
      body: `With the window open, click the face, edge or corner the comment is about. The window shows the part, and the comment is pinned to that exact spot; pick more to pin it to several. Each one has its own **×** to remove only it; the **×** beside the part makes it *Not about a part*.

On the whole robot, choose where it goes: **System** (the part's system) or **Robot** (the whole robot).`,
      video: "cad-comments/2",
      shot: "PC. With Add a comment open, click a plate's edge (the part chip appears in the window), then a hole on the same plate; point at the System | Robot switch.",
    },
    {
      title: "Write it, add a snip, and save",
      body: `Type in **What should change?**: say what's wrong and, if you know, what to do. **📷 Snip** lets you drag a rectangle over the view; in the **Snip** window draw on it with **✎ Pen**, then **Confirm**.

Press **Add comment** (or \`Ctrl Enter\`). Your view (camera, hidden parts, section, moved mechanisms) is saved with it.`,
      video: "cad-comments/3",
      shot: `PC. In Add a comment type "Hole is too close to the edge, move it 3 mm in", press 📷 Snip, drag a rectangle around the plate, circle the hole with the pen, press Confirm, then Add comment; the comment appears in the Comments column.`,
    },
    {
      title: "Find comments in 3D",
      body: `The box beside **Comments** at the top of the column shows each comment as a small bubble with its author's picture in the 3D view, coloured by its status. Tap a bubble for its popup and **Open**.

Hovering a comment in the column lights its spot. Tap its part tag to fly to that spot close up, or its version tag to see that version highlighted in **Versions**.`,
      video: "cad-comments/4",
      shot: "PC. Demo robot CAD page with a few comments: tick the box beside Comments so bubbles show in 3D; click a bubble (popup), press Open; close; hover a comment in the column (its face lights); click its part tag (the view flies to it).",
    },
    {
      title: "Reply, edit or delete",
      body: `Press **Reply** under a comment to answer; tap the comment's text to open its window with the whole thread, where a reply can have its own snip or **🔗 Link part**.

The **⋯** menu has **Author's view** (the view it was written from), **Edit** (your own comments) and **Delete** (yours while still Open; admins any).`,
      video: "cad-comments/5",
      shot: `PC. Press Reply under a comment, type "Fixed in V13?", send; open the comment's ⋯ menu and pick Author's view (the camera moves to the saved view).`,
    },
  ],
  tips: [
    "Right-click a part → **Add comment here** starts a comment already pinned to it.",
    "Use the funnel above the comments to show **Open + On it** (the default), one state, or **All**.",
    "Write comments from inside Onshape too: see [Comment from the Onshape panel](/tutorials/onshape/panel-comments).",
  ],
  troubleshoot: [
    {
      problem: "“Write the comment first.”",
      fix: "**What should change?** is empty. Type something, even a short line, before **Add comment**.",
    },
    {
      problem: "“That part isn't in this 3D model.”",
      fix: "The part was removed or renamed since the comment. Switch **Basepart | Final**, or look at the version the comment was written on in the version tree.",
    },
    {
      problem: "“Only its author deletes an Open comment.”",
      fix: "You can only delete your own comments, and only while they're **Open**. Ask an admin for others.",
    },
  ],
  related: ["cad-comment-states", "design-reviews", "panel-comments"],
});
