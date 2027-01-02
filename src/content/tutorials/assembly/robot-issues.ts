import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/issues/ (IssuesView.tsx, BrokeWindow.tsx, FixChoice.tsx, IssueWindow.tsx, CloseForm.tsx,
// IssueCard.tsx, PartIssues.tsx), src/lib/issues/ (rules.ts: states, who, causes; issues.ts: what each choice does),
// src/components/bom/fields.tsx (This broke in the status menu), src/lib/stickers/nextStep.ts, src/lib/push/events.ts,
// src/components/shell/LeftNav.tsx (Issues only in the Playing phase).
export default tutorial({
  slug: "robot-issues",
  category: "assembly",
  title: "When something breaks on the robot: Issues",
  summary: "Report what broke with a photo, say what goes in its place, and give the repair to someone. Once it's fixed, the reason is written down, so the same part doesn't break again.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "issue",
    "issues",
    "broke",
    "broken",
    "broken part",
    "this broke",
    "part broke in a match",
    "repair",
    "fix the robot",
    "spare",
    "replace a part",
    "lessons",
    "lessons learned",
    "why did it break",
    "make it stronger",
    "something to change",
    "my jobs",
    "close an issue",
  ],
  open: { href: "/robots/{robot}/issues", label: "Open Issues" },
  help: ["/robots/*/issues"],
  intro: `An **issue** is one thing that broke on the robot, or should change on it. It's a job: someone has it, it gets fixed, and then it's closed with the reason.

**Issues** is in the left panel under **Robot**, only while the robot is in the **Playing** phase (an admin sets the phase). The number beside it is how many aren't closed yet.

> Everyone can read issues. Reporting and fixing them need the Build Team or the CAD Team. Closing one is for the CAD Team, mentors and admins.`,
  steps: [
    {
      title: "A part broke: press This broke",
      body: `Find the part, tap its status, and press the red **This broke** at the bottom of the menu. It's there only when the part is **In Robot**. Scanning the part's QR sticker offers the same button.

Add a photo or write what happened: one of them is enough. The rest helps later:

- **Match**, **Practice** or **In the pit**. For a match, write the event and the match number too.
- **How many broke**, when the robot has more than one of it.

If it broke before, the window says so and links to the last time.`,
    },
    {
      title: "Say what goes in its place",
      body: `The best choice there is right now is already picked. Change it if you did something else:

- **Use a spare**: a finished spare. It's counted as used, so the next person sees how many are really left.
- **Take from the shelf**: for a bought part. The shelf's count goes down.
- **Make a new one** (or **Order a new one**): a new copy is released at once. One we make in the shop goes first in the queue.
- **Repair this one**: the same part goes back in. No count changes.
- **Decide later**: pick it in the issue afterwards.

A spare of another version than the robot's part is shown but never used, as it may not fit. Press **Save**.`,
    },
    {
      title: "Not one part? + New issue",
      body: `On the **Issues** page press **+ New issue** when it's about a whole system, the wiring or the whole robot. Pick **Broke** if it broke, or **Something to change** if it works but should be different.`,
    },
    {
      title: "Take the job",
      body: `**Open** lists what isn't closed yet. **Nobody has it** on a card means it waits for someone. Tap the card and press **I'll do it**, or pick another member under **Whose job**.

**My jobs** shows only yours, and the list beside it shows one system. With notifications on, you hear about a job given to you and when its new part is ready. **Share** sends a link to the issue.`,
    },
    {
      title: "Fixed: the robot works again",
      body: `When the robot works, open the issue and press the big **Fixed**. If nothing was picked under **What goes in its place**, you're asked to pick first.

Waiting for a new copy? The button says **Waiting for the new one** until that copy is in stock. Then it turns into **It's in the robot**: put it in and press it.

Did you fix it another way meanwhile? Change **What goes in its place**. What the first choice took is put back by itself.`,
    },
    {
      title: "CAD Team and mentors: say why, and close it",
      body: `A fixed issue reads **Fixed, cause missing** until someone answers two questions in it:

1. **Why did it break?** Too weak, material or print, assembly, wear, a hit. **Not known** is an answer too.
2. **What do we change?** **Make it stronger** writes a CAD comment asking for it. **Something else** and **Nothing** need a few words.

Press **Close the issue**. It moves to **Closed**. **Open it again** brings it back, and **Not fixed** sends a fixed one back to its owner.`,
    },
    {
      title: "Read the Lessons",
      body: `**Lessons** gathers every closed issue of the season, from all of its robots, by system. The parts that broke most come first, each with why it broke and what we change. **Copy list** copies it as text for a summary or a meeting.

Look there before you design or build a similar part.`,
    },
  ],
  tips: [
    "Report it right away, and write a few words beside the photo. The words and photos can't be changed after **Save**, and a week later nobody remembers what happened.",
    "The same system on Robot A and Robot B, and both are playing? **Fix on Robot A too** (or Robot B) in the issue opens a linked one there.",
    "Picked by mistake? Whoever reported an issue can delete it while nobody has it; after that only an admin can. What it took goes back.",
  ],
  troubleshoot: [
    {
      problem: "There's no Issues in the left panel",
      fix: "It shows only for a robot in the **Playing** phase. An admin changes the phase in the robot's settings (the gear on its card).",
    },
    {
      problem: "There's no This broke in the status menu",
      fix: "The part isn't **In Robot**, its robot isn't in the **Playing** phase, or you don't have a team yet.",
    },
    {
      problem: "A choice under What goes in its place is greyed out",
      fix: "There aren't enough of it: **None left**, or fewer than broke. When a new one can't be made right now, the reason is written under the choices.",
    },
    {
      problem: "“Say what went in its place first.”",
      fix: "**Fixed** needs to know which part went in, so the counts stay right. Pick one; **Repair this one** if it's the same part.",
    },
  ],
  related: ["pit-packing", "part-status", "print-stickers", "cad-comments"],
});
