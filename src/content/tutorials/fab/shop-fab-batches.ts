import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/fab/FabView.tsx (sections, ＋ Fab bar, drag and drop, long press),
// BatchCard.tsx (maker, one status, downloads), MachineFilters.tsx.
export default tutorial({
  slug: "shop-fab-batches",
  category: "fab",
  title: "Make a batch on Shop Fab",
  summary:
    "Group released parts of one material into a batch for one machine (the laser, the CNC router…), say who's making it, download its files and move it along until it's finished.",
  who: ["build"],
  minutes: 4,
  keywords: [
    "to fab",
    "shop fab",
    "batch",
    "create batch",
    "new batch",
    "add to batch",
    "laser",
    "cnc",
    "router",
    "lathe",
    "cut parts",
    "make parts",
    "manufacture",
    "machine",
    "released parts",
    "ready to fab",
    "in process",
    "finished",
    "my batches",
    "dxf",
    "step",
    "gcode",
    "download files",
  ],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["/robots/*/fab", "/robots/*/fab?machine"],
  intro: `**Shop Fab** is where the Build Team makes the parts the CAD Team released. Parts are made in **batches**: parts of the same material, cut together on one machine. The page reads top to bottom like the work itself: **Released** parts waiting, **Ready to Fab** batches, **In process**, and **Finished**.`,
  steps: [
    {
      title: "Open Shop Fab and pick a machine",
      body: `In the left panel, open **Shop Fab** (or press \`Shift F\`). The boxes at the top are the machines, each with how many parts wait for it; tap one to see only its work. The material boxes next to them narrow it to one stock, for example *6 mm aluminum*.

On a phone the machines are in one menu at the top.`,
      video: "shop-fab-batches/1",
      shot: "Phone. Open the left panel, tap Shop Fab; tap the machine menu at the top and pick Laser; tap a material box.",
      phone: true,
    },
    {
      title: "Press ＋ Fab and tap the parts to make",
      body: `Press the yellow **＋ Fab** button. A bar opens at the bottom: tap the **Released** cards you're going to cut together. They must share a material; parts of different stock each get their own batch.

On a phone you can also hold a Released card for a moment: Fab turns on with that card already picked.`,
      video: "shop-fab-batches/2",
      shot: "PC. Shop Fab with Released parts: press ＋ Fab, tap three Released cards of the same material; the bottom bar counts them.",
    },
    {
      title: "Create the batch, or add to one",
      body: `In the bar, leave **New batch** picked (or pick an unfinished batch of the same stock to add to), check the machine, and press **✓ Create batch** (or **✓ Add to batch**). The batch appears under **Ready to Fab**.

Dragging a Released card onto a batch, or onto the Ready to Fab section, does the same.`,
      video: "shop-fab-batches/3",
      shot: "PC. With cards picked, leave New batch, press ✓ Create batch; the batch appears under Ready to Fab. Then drag one more Released card onto it.",
    },
    {
      title: "Say who's making it and get the files",
      body: `On the batch card, pick your name as the maker: the card glows on your screen, and **My batches** at the top shows only yours.

The batch's download menu has everything the machine needs: **Layout**, **Layout STEP**, **All STEP**, **Layout DXF**, **All DXF**, and the batch's **G-code** when it has one. Tap the card to open it and see each part.`,
      video: "shop-fab-batches/4",
      shot: "PC. On the new batch card pick your name as maker (the card glows), open its download menu to show the file choices, close it, tap My batches.",
    },
    {
      title: "Move the batch along as you work",
      body: `Change the batch's status as the work moves on. One status covers every part in it, so the whole batch moves to **In process**, then to **Finished**. A part that needs something different (a re-cut, a second process) can be changed on its own after opening the batch.

Parts that still need post processing (deburring, tapping…) show up in **To Post Process** at the top until they're ticked off.`,
      video: "shop-fab-batches/5",
      shot: "PC. Change the batch status so it moves to In process, then to Finished; open the batch to show each part.",
    },
  ],
  tips: [
    "A Released part with no material can't join a batch: the card says so. Give it a material in its part window first.",
    "Switch between **Cards** and **List** at the top: List is quicker for long batches on a PC.",
    "New parts that arrived since your last visit glow until you tap anywhere.",
  ],
  troubleshoot: [
    {
      problem: "✓ Create batch stays grey",
      fix: "Pick at least one card, and make sure the parts share a machine: when no machine is picked at the top, the bar asks which one, and offers only machines every picked part can go to.",
    },
    {
      problem: "A part won't join the batch I picked",
      fix: "Only parts of the batch's stock, at its machine, can join it. Pick **New batch** instead, or check the part's material and machine.",
    },
    {
      problem: "I can't press ＋ Fab or change anything",
      fix: "You're read-only until you're on a team. Pick your team on **Profile**, or ask an admin on **Members**.",
    },
  ],
});
