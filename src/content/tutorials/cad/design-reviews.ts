import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/review/DesignReviews.tsx (Start / Finish windows, labels, toasts),
// src/lib/reviews/designReviews.ts (admins only, one open per robot, scope, errors),
// ReviewScreen.tsx (Start DR / Finish DR button, blue glow), Comments.tsx (DR chip, Add to DR…),
// Meeting.tsx (Present), src/app/onshape/panel/comments/PanelComments.tsx (Start / Finish from the panel).
export default tutorial({
  slug: "design-reviews",
  category: "cad",
  title: "Run a Design Review",
  summary:
    "Group the comments from one review meeting: an admin starts a Design Review, every new comment in its scope joins it, and finishing it can save a robot version of the design as reviewed.",
  who: ["admin"],
  minutes: 3,
  keywords: [
    "design review",
    "dr",
    "start dr",
    "finish dr",
    "review meeting",
    "cdr",
    "pdr",
    "mentor review",
    "add to dr",
    "dr filter",
    "present",
    "big screen",
  ],
  intro: `A **Design Review** (DR) is a review meeting kept in the app: its comments stay together, so after the meeting you can see what the mentors asked for and tick it off. Only one DR is open per robot at a time. Admins start and finish them; everyone comments.`,
  steps: [
    {
      title: "Start a DR",
      body: `On the robot's CAD page (whole robot, not an isolated system), press **Start DR** at the top of the left panel. In **Start a Design Review**:

- **Systems included**: **Whole robot**, or **Choose systems** and tick them (only systems linked to Onshape are listed).
- **State**: what's being reviewed and where it's at (*Intake and arm, first full CAD*).

Press **Start DR**. A blue glow in the corner of the 3D view shows a DR is open.`,
      video: "design-reviews/1",
      shot: `PC as admin. Demo robot CAD page: press Start DR; pick Choose systems, tick Intake; type "Intake and arm, first full CAD" in State; press Start DR; the toast and the blue corner glow show.`,
    },
    {
      title: "Comment during the review",
      body: `While it's open, every new comment on a system in the DR joins it on its own. Each one gets a **DR** tag; tap the tag for the DR's details.

A comment written before (or outside the scope) can be added from its **⋯** menu → **Add to DR…**.`,
      video: "design-reviews/2",
      shot: "PC. With the DR open, add a comment on an Intake part; point at its DR tag; open an older comment's ⋯ menu → Add to DR…, pick the DR.",
    },
    {
      title: "Present it on the big screen",
      body: `Press **Present** (under the robot's name; on a phone, in the Versions panel). The 3D view takes the whole screen with one comment beside it, and moves to what that comment is about.

- **Next** and **Previous**, the **← →** keys or a presenter's remote go through the comments, system by system. **Hide done** leaves out the finished ones.
- **On it**, **✓ Done**, **Send back** and replies work from the card, and **+ Add comment** adds one to the review.
- Comments others write on their phones show as **2 new** within seconds; press it to see them.
- After the last one there's a summary: how many are done, open and to check. **Esc** or **✕** goes back to the page as it was.

For a finished DR, pick it in the **DR's ▾** filter: **Present** is at the top of its comments.`,
    },
    {
      title: "See a DR's comments",
      body: `The **DR's ▾** filter above the comments shows only one DR's comments (or **All comments**). Use it after the meeting to go through what was asked, and with the status filter to see what's still open.`,
      video: "design-reviews/3",
      shot: "PC. Open the DR's ▾ filter above the comments, pick the open DR; then set the status funnel to All; switch the DR filter back to All comments.",
    },
    {
      title: "Finish the DR",
      body: `Press **Finish DR**. The window says which robot version it started on. Tick **Create a robot version for it** to save the whole robot as it was reviewed (its **Version name** is the next *R* number unless you change it), then press **Confirm**.`,
      video: "design-reviews/4",
      shot: "PC as admin. Press Finish DR; point at Started at robot version …; tick Create a robot version for it, leave the name; press Confirm; the toast shows and the blue glow goes.",
    },
  ],
  tips: [
    "Admins can start and finish DRs from the Onshape panel's Comment page too.",
    "Robot versions made by a DR show in the **Whole robot** version tree; see [The version tree](/tutorials/cad/cad-versions).",
  ],
  troubleshoot: [
    {
      problem: "“A Design Review is already open on this robot.”",
      fix: "Finish the open one first (its name shows beside the button), then start the next.",
    },
    {
      problem: "“Choose the systems being reviewed, or the whole robot.”",
      fix: "With **Choose systems** picked, tick at least one system.",
    },
    {
      problem: "I can't see Start DR",
      fix: "It's for admins only, and only on the whole robot's CAD page. Press **← Robot · whole robot** if a system is isolated.",
    },
  ],
  related: ["cad-comments", "cad-comment-states", "cad-versions"],
});
