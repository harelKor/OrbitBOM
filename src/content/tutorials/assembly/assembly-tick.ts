import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/assembly/Steps.tsx (Done, who and when, Progress), src/lib/assembly/view.ts (a sub-assembly step is done when its steps all are),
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
    "I'm on it",
    "screen stays on",
    "built it",
    "mark a step done",
    "mark step as done",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  intro: `Anyone on a team (Build or CAD) can tick steps. Ticks are shared: what you tick on your phone shows on everyone's screen.`,
  steps: [
    {
      title: "Open the sub-assembly you're building",
      body: `On **Assembly**, open the sub-assembly (or the system) you're working on (in **Branches**). Its steps are listed, with a count of steps done at the top.

Open the step you're going to build and press **I'm on it**: the others see your first name on it and in **Next steps**, and pick another one. It ends when you press **Done**, press it again, start another step, or after 3 hours. Someone else is on it? It asks before you take over.

While a step is open the phone's screen stays on, for up to 10 minutes without a touch.`,
      video: "assembly-tick/1",
      shot: "Phone as Build. Assembly page: tap Branches, then a sub-assembly under Intake; its steps show with '0/5' at the top.",
      phone: true,
    },
    {
      title: "Tick Done when a step is finished",
      body: `When you finish a step, press the big **Done** at its end. It closes and the next step opens. Your name and the time appear on its title, and the count at the top goes up; other phones show it within half a minute. A closed step that can be built now has a small **Done** on its title too. The step's parts that are in stock are counted into the robot with it (**In Robot**).

Only some of them are in? Open **Parts list** and tap each one and press **In Robot** instead, and tick **Done** later: nothing is counted twice.

Some of its parts aren't here yet? It asks before it marks the step done.

Ticked by mistake? Tap the green **Done** on the title to untick it: its parts come out too. It asks first when someone else ticked it, or some time ago.

CAD asked for more of a part after you built the step? The tick stays and the step says, for example, *2 more since it was built*. Put them in, then press **They're in**.`,
      video: "assembly-tick/2",
      shot: "Phone as Build. Open the first step and tap Done at its end; it closes, the next one opens and the count goes to 1/5. Tap the green Done on its title to untick, then tick it again.",
      phone: true,
    },
    {
      title: "Watch sub-assemblies fill up",
      body: `A step that stands for a whole sub-assembly is done by itself once every step inside that sub-assembly is ticked. Its system counts it, and the robot's system steps count the systems, so the robot's progress adds up from the bottom.

Finished steps show a green ✓ in the list.`,
      video: "assembly-tick/3",
      shot: "Phone. Tick the last step of a sub-assembly; go back to the system with the path at the top; the sub-assembly step there shows ✓.",
      phone: true,
    },
  ],
  tips: [
    "Read **Check before you continue** before ticking.",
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
