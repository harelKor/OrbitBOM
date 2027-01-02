import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/fab/FabView.tsx (Work / Plan, sections, ＋ Batch bar, drag and drop, long
// press), WorkView.tsx (Work mode), BatchCard.tsx (maker, priority, one status, download menu, GcodeRow, Delete fab,
// Remove from batch), MachineFilters.tsx (machine boxes, phone Machines, Filters / Materials),
// fabModel.ts (sections, statuses), src/components/shell/Shortcuts.tsx (Shift F), LeftNav.tsx.
export default tutorial({
  slug: "shop-fab-batches",
  category: "fab",
  title: "Work and plan on Shop Fab",
  summary:
    "Work mode shows you your own parts: press I'm on it, make them, press All made. Plan mode is where parts are grouped into batches, given to people and put in order.",
  who: ["build"],
  minutes: 5,
  keywords: [
    "to fab",
    "shop fab",
    "batch",
    "create batch",
    "new batch",
    "add to batch",
    "suggest batches",
    "laser",
    "cnc",
    "router",
    "lathe",
    "mill",
    "bending",
    "hadasa",
    "cut parts",
    "make parts",
    "manufacture",
    "machine",
    "released parts",
    "ready to fab",
    "in process",
    "finished",
    "my batches",
    "work mode",
    "plan mode",
    "i'm on it",
    "all made",
    "my machines",
    "who makes",
    "priority",
    "dxf",
    "step",
    "gcode",
    "g-code",
    "upload gcode",
    "download files",
    "delete batch",
    "which sheet",
    "take the sheet",
    "offcut",
    "keep the offcut",
    "same sheet",
    "filter by material",
  ],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["/robots/*/fab", "/robots/*/fab?machine"],
  intro: `**Shop Fab** is where the Build Team makes the parts the CAD Team released (see [Change a part's status](/tutorials/bom/part-status) for releasing). Parts are made in **batches**: parts of the same material, cut together on one machine. The switch at the top right has two modes. **Work** is for making parts: yours first, one button at a time. **Plan** is for handing out the work, and reads top to bottom like the work itself: **Released** parts waiting, **Batched** batches, **In process**, and **Finished**. The Build Team starts in Work, everyone else in Plan, and your device remembers what you picked.

> 3D printer parts are on [3D Printing](/tutorials/fab/print-parts) and partner factories' parts on [Factory Fab](/tutorials/fab/factory-fab), not here. Bought (COTS) parts go to [Orders](/tutorials/orders/how-ordering-works).`,
  steps: [
    {
      title: "Make your parts in Work",
      body: `Open **Shop Fab** (or press \`Shift F\`) and pick **Work**. The boxes on top pick the machines: **My machines**, any other one, or **All machines**. Under them: what **You're making**, what's **For you**, then the parts at those machines. An admin sets your machines in **Members**. **Filters** (**Materials** on a phone) narrows it all to one material.

1. Press **I'm on it** on a batch or a single part. It's yours and already in process. When more parts of the same material are waiting, a message at the bottom offers them: press **Add the others** and they join your batch. Parts of one material that you're making on one machine become one batch by themselves.
2. Make the parts. Count them with **−** and **+** (tap a batch to open its parts), or press **All made** when everything is done.
3. Answer **Where do they go?**: **Move to QA**, or **P-P first** if it still needs post processing. The sizes CAD checks next are written there, so measure them now. Put the parts in the drawer it names and press **Confirm**. Closed it with **Not yet**? **Move stage** on the card opens it again. Pressed **All made** too early? **Not made, undo**. Parts in post processing are under the glowing purple **Post Processing** box. What you moved to QA or P-P stays in its place, dimmed and crossed out, until you leave the page: press **Undo**, or pick another status on it.

**Finished** at the bottom holds the batches you made.

Every card keeps its status and downloads, and a tap on a part opens its part window. If a part has another machine, a message says which one comes next, and asks if you put it in the **Machining Box**. On the CNC, **Before you press Start** opens by itself when a part has something special: read it first. Pressed **I'm on it** by mistake? The small **×** on its picture puts it back, until you count a piece.`,
      video: "shop-fab-batches/9",
      shot: "Phone. Shop Fab in Work: press I'm on it on the first laser batch, answer Take the sheet?, press + on a part, then All made and Move to QA.",
      phone: true,
    },
    {
      title: "Put every part in its place",
      body: `When a part moves to QA the app asks if it's **in its system's QA Drawer**. If it isn't there yet, say so (take the tick off, or press **Not yet**): it waits in the yellow **To organise** box beside the machines.

Open **To organise** to see every part that isn't where it belongs, and pick where it is: **P-P Box**, **Machining Box** (cut, waiting for its next machine), its system's **QA Drawer** or its system's **Drawer**. Its yellow button says where it goes: put it there and press it. When several go to the same drawer, one button puts them all away. A part comes back here each time its status sends it to a new place, for example after QA passed.`,
      video: "shop-fab-batches/10",
      shot: "Phone. Shop Fab in Work: press Move stage on a batch, then Confirm; then press the yellow To organise box and pick P-P Box on a part.",
      phone: true,
    },
    {
      title: "Plan: pick a machine",
      body: `The rest of this page is **Plan**. The boxes at the top are the machines, each with how many parts wait for it; tap one to see only its work. **Filters** beside them shows one box per material, so you can narrow it to one stock, for example *6 mm aluminum*.

On a phone the machines fold behind a **Machines** button, and the materials behind **Materials**.`,
      video: "shop-fab-batches/1",
      shot: "Phone. Shop Fab in Plan; tap Machines at the top and pick Laser; tap Materials and pick one material box.",
      phone: true,
    },
    {
      title: "Press ＋ Batch and tap the parts to make",
      body: `Press the yellow **＋ Batch** button. A bar opens at the bottom: tap the **Released** cards you're going to cut together. Cards that can't join what you picked so far turn pale.

On a phone you can also hold a Released card for a moment: picking starts with that card. While picking, a long press and drag (or a mouse drag) draws a box that picks every card it crosses.

> The ＋ Batch button shows for anyone on a team (Build, CAD or an admin).`,
      video: "shop-fab-batches/2",
      shot: "PC. Shop Fab with Released parts: press ＋ Batch, tap three Released cards of the same material; the bottom bar counts them. Then drag a box over two more.",
    },
    {
      title: "Create the batch, or add to one",
      body: `In the bar, leave **New batch** picked (or pick an unfinished batch to add to), check the machine, and press **✓ Create batch** (or **✓ Add to batch**). You can also say who it's for and how urgent it is. If you picked parts of two materials, each material gets its own batch. The batch appears under **Batched**.

Dragging a Released card onto a batch, or onto the Batched section, does the same on a PC.

Many parts waiting? Press **Suggest batches** beside ＋ Batch. It puts them into batches by machine and material: untick what you don't want, open a row to take a part out or move it, pick who each batch is for, and press **Make**. **Can't start** below lists the parts that miss something: tap one to fix it.`,
      video: "shop-fab-batches/3",
      shot: "PC. With cards picked, leave New batch, press ✓ Create batch; the batch appears under Batched. Then drag one more Released card onto it.",
    },
    {
      title: "Say who it's for, and what comes first",
      body: `A new batch belongs to nobody, so anyone at that machine can take it. To give it to someone, pick their name in the box on the card: it shows under **For you** in their Work mode. Whoever presses **I'm on it** becomes its maker. Your own batches glow blue.

The status is under the batch's name (in Work, on the bottom of the picture). Tap the card to open it and see each part. The priority box (**High**, **Mid**, **Low**) shows on the open card: it colours the batch's text and moves it up or down everyone's list. Tap the card again (or anywhere else) to close it.`,
      video: "shop-fab-batches/4",
      shot: "PC. On the new batch card pick your name in the maker box (the card glows), then open it and set the priority box to High.",
    },
    {
      title: "Download the files for the machine",
      body: `Tap the batch's **download** icon. Its menu has only what fits this batch:

- **Layout**: opens [Auto Layout](/tutorials/fab/auto-layout), the parts nested on a sheet.
- **All STEP**: every part's STEP file (a sheet metal part comes flat).
- **Layout DXF** (laser batches): the whole sheet as one DXF.
- **All DXF**: every part's flat DXF in one zip, each file named with how many to cut.
- **All Parasolid** or another format, for a machine that takes it (Bending).
- **Layout STEP**, once the batch has a [layout in Onshape](/tutorials/fab/auto-layout).

Files come from Onshape, so the first download of a part can take a few seconds.`,
      video: "shop-fab-batches/5",
      shot: "PC. On a laser batch card click the download icon to show the menu (Layout, All STEP, Layout DXF, All DXF), click All DXF; the zip downloads.",
    },
    {
      title: "Add the G-code, if the machine needs one",
      body: `Open the batch and press **Upload G-code**, then pick the file your CAM program made. The batch's parts that haven't started move to **Gcoded** (*Sliced* on a printer). The closed card then shows a G-code icon that downloads it at the machine.

**Replace** puts in a newer file; **Remove** takes it off.`,
      video: "shop-fab-batches/6",
      shot: "PC. Open a CNC batch, press Upload G-code, pick a .nc file; the file name shows with Replace / Remove; close the batch, point at the G-code icon on the card.",
    },
    {
      title: "Move the batch along as you work",
      body: `In Work the big button does this for you. In Plan, tap the batch's status and pick the next one. One status covers every part in it, so the whole batch moves to **In process** (it reads *Cutting* on the laser, *Machining* on the CNC), then to **Finished**. Dragging a batch to another section does the same on a PC.

Inside an open batch each part has its own status and counter, so one part can be re-cut while the rest move on. Counting pieces is in [Count parts as you make them](/tutorials/fab/count-parts-made).`,
      video: "shop-fab-batches/7",
      shot: "PC. Tap the batch's status pill, pick In Process 1 (shows Cutting); the batch moves to In process. Then pick Ready QA; it moves to Finished.",
    },
    {
      title: "Take the sheet, keep the offcut",
      body: `A started batch has a yellow **Which sheet?** button. Press it and **Take the sheet?** suggests one from the shelf that fits its parts. Press **Take it** and Inventory counts it out. **Other size** picks other pieces, **Same sheet as another batch** shares one that's already out, and **Not from our shelf** is for material that isn't in Inventory.

When the cutting is done the app asks **Keep the offcut?** with the size filled in: measure, correct it and press **Keep it**, or **Nothing left**. A tube or bar asks once, at the start, how much goes back on the rack.

**Later** leaves the yellow button on the batch card, for you or anyone else. The open batch shows what was taken and kept, with **Undo** and **Take another**.

When parts join a batch that has a sheet, or some are cut again after a failed QA, the yellow button comes back: **Same sheet**, or **Another one**.`,
      video: "shop-fab-batches/8",
      shot: "Phone. Move a laser batch to In process, press its Which sheet? button, then Take it. Move it to Ready QA; in Keep the offcut? correct the size and press Keep it.",
      phone: true,
    },
  ],
  tips: [
    "One part, no batch needed: tap the status on its **Released** card and pick the next one, or drag it to **In process** on a PC.",
    "A Released part with no material shows a red **No material** tag and can't join a batch. Give it a material in its part window first.",
    "A part in a batch with no machine or material gets a glowing yellow sparkle button on its picture: tap it to give it the batch's.",
    "Switch between **Cards** and **List** at the top: List is quicker for long batches on a PC.",
    "New parts that arrived since your last visit glow until you tap anywhere.",
    "**Remove from batch** (under a part in an open batch) takes the part out and leaves its status as it is: a part not started yet shows under Released again. **Delete fab** removes the batch only; its parts stay on the BOM with their status. If nobody started it, its sheet goes back on the shelf too (untick **Put the sheet back** to leave it out).",
  ],
  troubleshoot: [
    {
      problem: "✓ Create batch stays grey",
      fix: "Pick at least one card, and make sure the parts share a machine: when no machine is picked at the top, the bar asks which one, and offers only machines every picked part is at.",
    },
    {
      problem: "A card turns pale when I press ＋ Batch",
      fix: "Only loose **Released** parts with a material can join, at the machine of what you picked first (or of the batch picked in the bar). Parts already in a batch stay in it.",
    },
    {
      problem: "“Clear the pieces counted?”",
      fix: "Moving a part back (for example from In process to Batched) starts its process over, so its count goes back to 0. Press **Move** only if that's what you want.",
    },
    {
      problem: "A red ⚠ line on a batch",
      fix: "The batch breaks a rule: a part with no material, mixed stock, or a part that isn't at the batch's machine. Fix that part's material or machine, or remove it from the batch.",
    },
    {
      problem: "I can't press ＋ Batch or change anything",
      fix: "You're read-only until you're on a team. Ask an admin to put you on one in **Members**.",
    },
  ],
  related: ["count-parts-made", "auto-layout", "multi-process-parts"],
});
