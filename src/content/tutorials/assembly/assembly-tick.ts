import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/assembly/Steps.tsx (Done, who and when, Progress), BuildMode.tsx (Done), src/lib/assembly/view.ts (a sub-assembly step is done when its steps all are),
// src/app/(app)/robots/[robotId]/assembly/actions.ts (tickAssemblyStep: work),
// src/app/(app)/robots/[robotId]/assembly/page.tsx (canTick = work).
export default tutorial({
  slug: "assembly-tick",
  category: "assembly",
  title: "Tick steps as you build",
  summary:
    "Mark each assembly step Done as you finish it, so the whole team sees how far each system and sub-assembly is and who did what.",
  who: ["build", "cad"],
  minutes: 2,
  keywords: [
    "tick",
    "tick step",
    "mark done",
    "step done",
    "check off step",
    "finished step",
    "assembly progress",
    "untick",
    "who built",
    "built it",
    "mark a step done",
    "mark step as done",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  intro: `Anyone on a team (Build or CAD) can tick steps. Ticks are shared: what you tick on your phone shows on everyone's screen.`,
  steps: [
    {
      title: "Open the sub-assembly you're building",
      body: `On **Assembly**, open the sub-assembly (or the system) you're working on (its step's **Open** button, or **Branches**). Its steps are listed, with a count of steps done at the top. **Start building** shows them full screen with big buttons.`,
      video: "assembly-tick/1",
      shot: "Phone as Build. Assembly page: tap Branches, then a sub-assembly under Intake; its steps show with '0/5' at the top.",
      phone: true,
    },
    {
      title: "Tick Done when a step is finished",
      body: `When you finish a step, press **Done** on it. Your name and the time appear next to it, and the count at the top goes up. The step's parts that are in stock are counted into the robot with it (**In Robot**).

Only some of them are in? Press **In Robot** beside each one instead, and tick **Done** later: nothing is counted twice.

Ticked by mistake? Tap **Done** again to untick it: its parts come out too.`,
      video: "assembly-tick/2",
      shot: "Phone as Build. On the first step tap Done; the name and time show beside it and the count goes to 1/5. Tap Done again to untick, then tick it again.",
      phone: true,
    },
    {
      title: "Watch sub-assemblies fill up",
      body: `A step that stands for a whole sub-assembly is done by itself once every step inside that sub-assembly is ticked. Its system counts it, and the robot's system steps count the systems, so the robot's progress adds up from the bottom.

Finished steps show a green ✓ in the list. **Start building** begins at the first step still to do, so you start where you stopped.`,
      video: "assembly-tick/3",
      shot: "Phone. Tick the last step of a sub-assembly; go back to the system with the path at the top; the sub-assembly step there shows ✓.",
      phone: true,
    },
  ],
  tips: [
    "Read **Check before you continue** before ticking. **⚠ Critical step** means a mistake here is hard to fix later.",
  ],
  troubleshoot: [
    {
      problem: "“Ask an admin to put you on a team (Build or CAD) to make changes.”",
      fix: "Ticking needs a team. Pick yours on **Profile**, or ask an admin on **Members**.",
    },
    {
      problem: "A sub-assembly step has no Done box, only a count",
      fix: "It ticks itself when every step inside that sub-assembly is done. Open it and tick its own steps.",
    },
  ],
  related: ["assembly-guide", "assembly-write"],
});
