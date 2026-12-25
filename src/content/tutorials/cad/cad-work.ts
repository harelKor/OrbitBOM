import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/cad-work/page.tsx, src/components/cad/CadWork.tsx (the six
// steps), src/lib/cad/work.ts (which part is in which step), src/components/drawing/makeDrawings.ts.
export default tutorial({
  slug: "cad-work",
  category: "cad",
  title: "See what your parts need from you",
  summary: "CAD work is the CAD Team's page: comments to fix, parts waiting for QA, parts that changed, then setting up, drawing and releasing, one step at a time for your system.",
  who: ["cad"],
  minutes: 2,
  keywords: ["cad work", "what do i do now", "my system", "what's left before release", "waiting for qa", "set up parts", "missing drawings", "make all drawings", "release parts", "send to shop", "changed parts"],
  open: { href: "/robots/{robot}/cad-work", label: "Open CAD work" },
  help: ["/robots/*/cad-work"],
  intro: "It opens on the system set in your [profile](/tutorials/team/your-profile); pick another, or **All systems**, at the top. An orange line on top means a check of the BOM found changes nobody has committed yet.",
  steps: [
    {
      title: "First, what others wait for",
      body: `- **Comments**: tap **Show in 3D** to see what it's about, **I'm on it** when you start, and **Done** when it's fixed. It then waits for a mentor.
- **QA**: made parts to check. **Check** opens the part's checklist.
- **Changed**: released parts that changed in Onshape since. **Send to shop** gives the shop the new one.`,
    },
    {
      title: "Set up new parts",
      body: "Say **We make it** or **We buy it**, then its machine and material. **Suggest** fills them in from the part's shape and name; you check each one with ✓ or ✕.",
    },
    {
      title: "Drawings",
      body: "**Make all drawings** draws every machined part that has none. Open each one, tick its checklist, and fix what's missing.",
    },
    {
      title: "Release",
      body: "Parts here have everything they need. Untick what should wait, press **Release**, and go over the system's checklist. The shop sees them at once.",
    },
  ],
  tips: ["A part with something missing stays in **Set up** or **Drawings**, so an empty list there means the system is ready to release."],
  related: ["cad-page", "part-drawings", "cad-comment-states"],
});
