import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/assembly/Steps.tsx (Edit steps / Done editing, + Step, + Sub-assembly
// step, + System step, + Step here, + Sub-assembly here, ↑ ↓ Edit Delete, Rename, "CAD changed…",
// countUnused), StepEditor.tsx (New step window: tap parts, PartSearch, Title, What to do,
// tools, check, Bring in earlier steps, Save step), PictureEditor.tsx (pictures, labels, right and wrong; New sub-assembly: name and parts),
// src/app/(app)/robots/[robotId]/assembly/actions.ts (instruct), src/lib/assembly/subs.ts.
export default tutorial({
  slug: "assembly-write",
  category: "assembly",
  title: "Write assembly steps",
  summary:
    "Turn the CAD into a build guide: for each system and sub-assembly, add steps with the parts they add, pictures that move, short instructions, and place each sub-assembly in its system's order. CAD Team.",
  who: ["cad", "admin"],
  minutes: 5,
  keywords: [
    "write steps",
    "edit steps",
    "add step",
    "add a step",
    "add a step to the assembly guide",
    "new step",
    "create assembly guide",
    "write assembly instructions",
    "sub-assembly step",
    "reorder steps",
    "delete step",
    "rename sub-assembly",
    "bring in earlier steps",
    "step picture",
    "add a picture",
    "add a label to a step",
    "right and wrong picture",
    "hebrew step text",
    "copy guide",
    "copy steps from robot b",
  ],
  open: { href: "/robots/{robot}/assembly", label: "Open Assembly" },
  intro: `Writing steps is for the CAD Team (and admins). Each step adds some parts, shows them from a good angle and says what to do. A system's own column lists its loose parts' steps and places its sub-assemblies in order; each sub-assembly gets its own steps on its own page.

> It's a tree: the robot's steps, a system's steps, a sub-assembly's steps. A sub-assembly is made as a step of its system, and a system is placed as a step of the robot, so each page reads in build order.`,
  steps: [
    {
      title: "Open a system and press Edit steps",
      body: `On **Assembly**, open the system or sub-assembly you want to write, and press **Edit steps** at the top. Each step gets **↑ ↓**, **Edit** and **Delete**, and **+ Step here** before it (on a system's page also **+ Sub-assembly here**, on the robot's **+ System here**), and the list gets **+ Step** and **+ Sub-assembly** (or **+ System**).

The note under the list says how many parts here aren't in a step yet (not every part needs one).`,
      video: "assembly-write/1",
      shot: "PC as CAD. Assembly page: open the Intake system, click Edit steps; point at the ↑ ↓ Edit Delete buttons, + Step here / + Sub-assembly here, and the + Step / + Sub-assembly buttons under the list.",
    },
    {
      title: "Or take the finished system apart",
      body: `The fastest way to write a whole system, on a computer or a tablet: on its page press **Take it apart**. Tap a part and it slides off; when screws hold it, **Take them too** takes them first. The app turns the list round: the last thing off is the first step.

- **New step** closes what you just took off, and the next part starts another step. **Undo** puts the last one back, as many times as you like.
- **Pick several** (or **Shift**, or a box) takes parts off together. **Make a sub-assembly** takes a bunch off whole; open it in the list and press **Take it apart** to write its own steps.
- In the list a step can be renamed, split, joined with the step before, or moved **Earlier** and **Later**.

Closing the window loses nothing: it goes on where you were, on the same device. **Save the steps** adds them as drafts, each with its picture and movement already made; go over them, add what a builder should know, and approve.`,
    },
    {
      title: "Add a step: pick its parts",
      body: `Press **+ Step** (or **+ Step here** to put it before that step). The **New step** window shows the system in 3D: parts not used yet are see-through, parts from earlier steps are grey.

Tap the parts this step adds: they turn orange. A tap takes just that copy (one screw of twelve); **Shift**-click takes every copy. Or search for them in **Parts in this step** (COTS hardware is there too): the list shows how many copies this step has and how many other steps use, **+1** takes one more copy and **All** every copy. Tap **✕** to drop a part.`,
      video: "assembly-write/2",
      shot: "PC as CAD. Click + Step; in the New step window click three parts in the 3D (they turn orange), then search 'bearing' in Parts in this step and pick one; remove one with ✕.",
    },
    {
      title: "Title, tools, and the pictures",
      body: `On **Step**: a short **Title** like *Press bearings into the side plates*, the **Tools**, and **Check before you continue**: one thing the builder can check by hand or eye. **Watch out** is for the one costly mistake that is easy to make in this step, and **Why now** for why it comes at this point, when a builder would wonder; leave both empty otherwise. **Note** is only for what the pictures don't say. **Bring in earlier steps** draws a finished earlier step in one colour.

**+ Picture** adds a picture, one action in each:

- Turn the 3D the way a builder should look, then **Use this view**. Write **What to do in this picture** in one line. Tick **Turn it over first** when the build is turned over for this picture: the film swings round slowly and says so.
- **What slides in**: **+ All of this step's parts**, or tap a part and **Slides in**. **Find the free way** works out the direction it can really go in; set **How far** and check with **Replay**.
- **Add a label**, then tap the hole or face it points at. Drag the label where it reads best.
- **Cut it open** shows what's inside; tap a part for **See-through** or **Hide**.
- Tap a part and **Easy to put in wrong** makes the two pictures under **Right and wrong**.

**English | עברית** at the top switches the text you're writing; a text with only one language shows in that one. **Undo** takes back the last change. Press **Save step**.`,
      video: "assembly-write/3",
      shot: "PC as CAD. In the New step window type a title, click + Picture, rotate the view, click Use this view, click + All of this step's parts, Find the free way, Replay; click Add a label and a hole; Save step.",
    },
    {
      title: "Make sub-assemblies",
      body: `On a system's page, **+ Sub-assembly here** (or **+ Sub-assembly** under the list) makes a sub-assembly as a step of the system. Type its **Sub-assembly name**, then pick its parts like a step's: tap them in the 3D or search for them. A part already in another sub-assembly moves into this one. Set the view and **Save step**.

Builders tap **Open** on that step to see the sub-assembly's own steps; write those on its page the same way. **Edit** on the step renames it or changes its parts; **Delete** deletes the sub-assembly with its steps (it says how many), and its parts go back to the system.`,
      video: "assembly-write/4",
      shot: "PC as CAD. Intake system in Edit steps: click + Sub-assembly here, type 'Roller arm', click four parts in the 3D, Save step; click Open Roller arm.",
    },
    {
      title: "Place systems on the robot's page",
      body: `The robot's page has its own steps too. **+ System here** adds a step that stands for a whole system: pick it in **System**, optionally give it a title, set the view, and save. That's how the robot's page says in which order systems are built and joined.

On a sub-assembly's page in **Edit steps**, **Rename** changes its name.`,
      video: "assembly-write/5",
      shot: "PC as CAD. Robot's page in Edit steps: click + System here, pick 'Intake', Save step.",
    },
    {
      title: "Check Claude's drafts",
      body: `Claude can write the first draft of a system's steps from the CAD. A draft has a dashed number and a **Draft** tag, and only the CAD Team sees it: builders don't, and it can't be ticked.

Open each one, play it, and fix what's wrong with **Edit** (or **Delete** it). **Approve** shows it to everyone and goes on to the next draft. **Approve all**, above the list, does the whole column with its sub-assemblies: only after you looked at each one.

**Robot A** and **Robot B** of a season share a guide: on a system with no steps, whose twin on the other robot has some, press **Copy Robot B's guide**. Its steps, sub-assemblies and pictures come as drafts to check, with the parts' own QA lines. Steps whose parts changed are listed above: each says which part isn't the same. Fix it with **Edit**, then **Approve**.`,
    },
    {
      title: "Steps to look at",
      body: `A yellow bar above the steps lists the approved ones that need you. Only the CAD Team sees it. Tap one to go there.

- **Somebody asked about it**: a builder pressed **?** on a line. Under the line it says what wasn't clear, and who asked. Fix the picture with **Edit**; saving it clears the question. Nothing to fix? Press **Fixed**.
- **Changed in CAD**: a part of the step has a new shape, moved, or comes in another amount since its pictures were drawn. Look at the pictures: **Still right**, or **Edit**.
- **New pictures wait**: Claude drew the step's pictures again. You see the new ones, builders still the old. **Use them**, or **Keep the old ones**.`,
    },
    {
      title: "Reorder, edit, and finish",
      body: `Use **↑** and **↓** to move a step, **Edit** to change it, **Delete** to remove it (it asks first; it can't be undone). Press **Done editing** when you're finished.

When the CAD changes and a step's parts leave the BOM, the step says *CAD changed: some of its parts left the BOM. Edit it to check.*`,
      video: "assembly-write/6",
      shot: "PC as CAD. In Edit steps, move a step up with ↑, open Edit on it and close, then click Done editing.",
    },
  ],
  tips: [
    "Write steps in the order the shop builds: loose parts and small sub-assemblies first, then bring them together.",
    "Short steps are easier to follow on a phone: two to six parts per step works well.",
  ],
  troubleshoot: [
    {
      problem: "“Only the CAD Team can write assembly steps.”",
      fix: "Writing is for the CAD Team and admins. Build members read and tick steps.",
    },
    {
      problem: "“Give the step a title.” / “Give the sub-assembly a name.”",
      fix: "A normal step needs a title; a sub-assembly needs a name; a system step needs its system picked.",
    },
    {
      problem: "“No 3D model yet: the step saves without a view.”",
      fix: "The robot's 3D model hasn't been exported. Press **Update 3D model** on the robot dashboard, then edit the step to add its view.",
    },
  ],
  related: ["assembly-guide", "assembly-tick", "sync-system"],
});
