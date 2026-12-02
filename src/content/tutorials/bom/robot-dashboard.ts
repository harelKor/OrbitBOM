import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/page.tsx (LaunchCard, AreaCard, status body, Inventory box,
// All parts), src/components/dashboard/RobotViewer.tsx, StatusPanel.tsx, src/components/qa/QaBox.tsx,
// src/components/fab/PostProcessBox.tsx, src/components/shell/RobotSwitcher.tsx, LeftNav.tsx, Shortcuts.tsx.
export default tutorial({
  slug: "robot-dashboard",
  category: "bom",
  title: "Read the robot dashboard",
  summary:
    "The robot's home page: how many parts wait in Shop Fab, 3D Printing and Factory Fab, how far the build is, which parts wait for QA or post processing, the robot in 3D coloured by status, and every part below.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "dashboard",
    "robot page",
    "robot dashboard",
    "overview",
    "home of the robot",
    "progress",
    "percent done",
    "how much is done",
    "status breakdown",
    "by process",
    "3d status view",
    "3d assembly status view",
    "part colours",
    "my batches",
    "you have",
    "ready for qa",
    "post process",
    "all parts",
    "items short",
    "update 3d model",
  ],
  open: { href: "/robots/{robot}", label: "Open the robot dashboard" },
  help: ["/robots/*", "/robots/*/main"],
  intro: `Every robot has a **dashboard**: one page that tells you where the build stands. Open it from **Robot Dashboard** at the top of the left panel (or press \`Shift D\`).

> The dashboard looks the same for everyone. A box **glows** when it holds work for your team.`,
  steps: [
    {
      title: "Pick the robot",
      body: `The **Robots** panel on the right lists the team's robots. Tap one to pick it: the left panel's links (Robot Dashboard, Shop Fab, CAD, Assembly…) now open that robot's pages. Tap the robot you already picked to open its dashboard.

Under the picked robot you see its **systems** (Drivetrain, Intake…). Tap a system to open its BOM page.

On a phone, open it with the **Robots and systems** button in the top bar.`,
      video: "robot-dashboard/1",
      shot: "PC. Any page with the Robots panel open on the right: click Demo Bot (it highlights, its systems list under it), click it again so its dashboard opens.",
    },
    {
      title: "The work boxes at the top",
      body: `The big boxes count parts waiting in each place they are made:

- **Shop Fab**: parts on the team's own machines, *in process* and *released* (waiting to start). When you have batches of your own still to make, it glows and says **You have N**; a tap opens only your batches.
- **3D Printing** and **Factory Fab**: parts for the team's printers and for partner factories, and how many of them are released.

Tap a box to open that page.`,
      video: "robot-dashboard/2",
      shot: "PC. Dashboard top: hover the Shop Fab box (point at its 'You have 2' tag), then the 3D Printing and Factory Fab boxes; click Shop Fab so it opens filtered to My batches.",
    },
    {
      title: "How far the robot is: Status, QA and Post Process",
      body: `The **Status** box shows a ring with the percent of parts done, and how many parts are in each status (Released, In Process 1, Ready for QA…). Under it, **By process** shows each machine's progress bar; tap one to open that machine's list.

Next to it:

- **Ready for QA**: parts the shop finished and the CAD Team should check. CAD members check them off there.
- **Post Process**: parts that still need deburring, tapping and so on. Anyone on a team counts them off.

On a phone the Status box is folded under the Inventory box; tap **Status** to open it. On a PC with room for it, the Status box starts folded as a narrow **Status** tab beside the 3D view: tap it to open it, and its arrow folds it again. With both side panels open it's left out; close one to see it.`,
      video: "robot-dashboard/3",
      shot: "PC. Dashboard: point at the completion ring and the status list, hover one By process bar, then click the Ready for QA box so its window opens; close it.",
    },
    {
      title: "The robot in 3D, coloured by status",
      body: `The **3D Assembly Status View** draws the whole robot. Each part has its status colour, so you can see at a glance what is made and what isn't.

- Turn the robot with a right-drag on a PC (a left-drag draws a selection box) or one finger on a phone; scroll or pinch to zoom.
- Click a part to pick it; right-click (or long-press on a phone) for **Open part** and **Open system**.
- Click beside the model to open it large over the page; \`Esc\` goes back.
- **Part colours** switches between **Status** (see-through, in status colours, the slider sets how much) and **CAD** (as Onshape draws it, with a light status tint).

CAD members also see **Update 3D model**: it reads the robot from Onshape again. It uses Onshape calls, so only press it when the model is really out of date.`,
      video: "robot-dashboard/4",
      shot: "PC. Dashboard 3D view: drag to turn, scroll to zoom, click a part, right-click it to show Open part / Open system, Esc; click beside the model so it opens large; switch Part colours from Status to CAD and back; Esc.",
    },
    {
      title: "Inventory, Recent actions and All parts",
      body: `Lower down:

- The **Inventory** box says how many shelf items are short for this robot. Tap it for the robot's inventory page.
- **Recent actions** shows the team's latest changes to this robot's parts, with who made them and the parts' pictures. Tap one to jump to those parts; its **X** hides it for you.
- **All parts** lists every part of the robot, one folding section per system. The search box in the top bar filters it as you type, and the Type, Material and Process filters work as on a system page.`,
      video: "robot-dashboard/5",
      shot: "PC. Scroll down the dashboard: point at the Inventory box, the Recent actions boxes, then type 'bearing' in the top bar search so All parts filters; clear it.",
    },
  ],
  tips: [
    "A robot's pages remember the robot: picking another robot on its Shop Fab page opens Shop Fab for the new robot.",
    "Statuses and their colours are the same on every page. A part's status moves by itself as parts are counted, so the ring is always up to date.",
    "To see one system's parts with all its tools (views, Bulk edit, Versions), open the system: see [Find parts on a system's BOM page](/tutorials/bom/system-bom).",
  ],
  troubleshoot: [
    {
      problem: "“No parts yet. Pick a system on the right and update its BOM.”",
      fix: "None of the robot's systems has parts yet. The CAD Team links each system to its Onshape assembly and syncs it: see [Link and sync a system from Onshape](/tutorials/onshape/sync-system).",
    },
    {
      problem: "The 3D view says the robot model shows once its systems are linked to Onshape",
      fix: "Link the systems first, then a CAD member presses **Update 3D model** on the dashboard.",
    },
    {
      problem: "The 3D view says it couldn't load and offers Retry",
      fix: "The model file didn't arrive (often a weak connection). Press **Retry**; don't press Update 3D model, which would spend Onshape calls on a model that is already there.",
    },
  ],
  related: ["system-bom", "part-status", "sync-system", "shop-fab-batches"],
});
