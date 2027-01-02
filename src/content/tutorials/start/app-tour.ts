import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/page.tsx (Home tiles), src/components/shell/TopBar.tsx, LeftNav.tsx,
// RobotSwitcher.tsx (robot cards, system tiles, Outdated), Appearance.tsx (Card size, Card text,
// Colour, Ctrl / Shift + wheel, pinch), ShadeSlider.tsx (Grayscale), Arrivals.tsx (glowing links).
export default tutorial({
  slug: "app-tour",
  category: "start",
  title: "The app in 2 minutes",
  summary:
    "A quick tour of OrbitParts: the Home tiles, the pages panel on the left, the projects panel on the right and the top bar. Read this first.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "tour",
    "overview",
    "first time",
    "new member",
    "getting started",
    "how does the app work",
    "layout",
    "home",
    "left panel",
    "right panel",
    "side panel",
    "menu",
    "pages",
    "projects panel",
    "systems",
    "switch robot",
    "card size",
    "bigger cards",
    "text size",
    "dark mode",
    "dark theme",
    "grayscale",
    "greyscale",
    "colour",
    "color",
    "theme",
  ],
  open: { href: "/", label: "Open Home" },
  help: ["/"],
  intro: `OrbitParts is team 1690's app for the robot's parts: the **BOM** (every part of the robot, from Onshape), making parts (**Shop Fab**), buying parts (**Orders**), the shop's shelf (**Inventory**) and the robot in 3D (**CAD**).

Every page has the same frame: a blue **top bar**, the **pages** panel on the left and the **projects** panel on the right.`,
  steps: [
    {
      title: "Home: big tiles",
      body: `The app opens on **Home**. Each tile is one part of the app, and you get the ones your team uses most. The Build Team has **Shop Fab**, **BOM** and **Inventory**; the CAD Team has **BOM**, **CAD** and **Inventory**; admins have all but Shop Fab, with **Orders**.

- **Shop Fab**: the parts the team is making.
- **BOM**: the robot you're working on, and how much of it is done.
- **Inventory**: everything on the shop's shelves.
- **Orders**: parts the team needs to buy.
- **CAD**: the whole robot in 3D, with comments. An orange number on it means comments are waiting for you.

Tap a tile to go there.`,
      video: "app-tour/1",
      shot: "Phone. Signed in as an admin, Home page with the four tiles; tap nothing, slowly scroll the eye over BOM, Inventory, Orders, CAD (zoom on the CAD tile's orange badge), then tap BOM so the robot dashboard opens.",
      phone: true,
    },
    {
      title: "The pages panel (left)",
      body: `The ☰ button at the top left opens the **pages** panel. On a PC it stays open beside the page; on a phone it slides over it.

On top are **Home**, **Robot Dashboard** and **Inventory**. The rest is in groups; tap a group's name to open or close it (the other team's starts closed):

- **Make**: Shop Fab, 3D Printing and Factory Fab.
- **Stock & orders**: Orders, Robot inventory and Lent items.
- **Design**: CAD, AI review and AI logs.
- **Robot**: Assembly and Pit, with **Wiring** once the robot has one and **Issues** once it drives.

The small arrows open a page's list (machines, printers, order lists, inventory categories). Numbers show how many parts wait there.

At the bottom: **Tutorials**, **Members** and **Profile** (your name and **Sign out** are there). A link that glows has new parts you haven't looked at yet.`,
      video: "app-tour/2",
      shot: "Phone. Tap ☰ (top left); the pages panel slides in. Tap the arrow beside Shop Fab to show the machines, then the arrow beside Inventory; scroll to the bottom to show Tutorials, Members, Profile. Tap outside the panel to close it.",
      phone: true,
    },
    {
      title: "The projects panel (right)",
      body: `The button at the top right (the stacked squares) opens the **Projects** panel. Each robot card shows its year and how much is done.

- Tap a robot to work on it. On a robot's page (its dashboard, Shop Fab…) you jump to the same page of the other robot.
- On the Build Team a project can be dimmed (*No access*): the team works on another one. Tap it and press **Request access**; it opens once an admin approves.
- Under the robots are the chosen robot's **systems** (Intake, Drivetrain…), each with its % done. Tap one to open its parts.
- A red **Outdated** badge on a system means its last update from Onshape wasn't finished. CAD members fix it from the system's Versions.

The robot you pick here is the one every robot page (Dashboard, Shop Fab, CAD…) opens.`,
      video: "app-tour/3",
      shot: "PC. Click the stacked-squares button at the top right; the Projects panel shows. Click Demo Bot's card, then a system tile (Intake) so its BOM page opens.",
    },
    {
      title: "Make it comfortable: size, text and colours",
      body: `In the left menu, under the page links, open **Appearance**: it holds four sliders. They change only your own screen, and the app remembers them on this device.

- **Card size**: bigger or smaller part cards. It snaps to sizes where the cards fill the row.
- **Card text**: the text inside the cards. **Reset** puts it back.
- **Grayscale**: from white (left) to the dark theme (right), and any grey in between.
- **Colour**: the app's main colour. **Reset** brings back Orbit blue.

> Shortcuts: \`Ctrl\` + mouse wheel over cards changes their size, \`Shift\` + wheel their text. On a phone, pinch the cards with two fingers.`,
      video: "app-tour/4",
      shot: "PC. On a system page with part cards: open Appearance near the bottom of the left menu, drag Card size bigger then smaller, drag Card text up, drag Grayscale all the way right (dark) and back to the middle, drag Colour to green then press Reset.",
    },
    {
      title: "The top bar",
      body: `From left to right:

- ☰: the pages panel.
- The **search box**: finds parts, inventory items, pages and tutorials (on a phone, tap the 🔍 button). See [Search and keyboard shortcuts](/tutorials/start/search-and-shortcuts).
- **Scan**: point the camera at a part, a sticker or a drawer's code to find it. See [Scan a part with the camera](/tutorials/inventory/scan-item).
- **Undo** and **Redo**: take back your last change. See [Undo a mistake](/tutorials/start/undo-and-recent-actions).
- **?**: help for the page you're on.
- **Edit | CAD | Build**: only admins see this; it switches their mode. See [Your team and mode](/tutorials/start/modes-and-teams).
- The stacked squares: the projects panel.`,
      video: "app-tour/5",
      shot: "PC. Point at each top bar control in turn, left to right (☰, search box with its Ctrl K hint, Undo, Redo, ?, the robots button), with a caption naming each. Signed in as a Build Team member, so no mode switch.",
    },
  ],
  tips: [
    "Lost? **Home** in the pages panel always brings you back to the big tiles.",
    "Drag the edge of the pages panel on a PC to make it wider or narrower. Very narrow, it shows only the icons.",
    "New here? Read the [Getting started](/tutorials/start) tutorials in order: they take about 15 minutes in all.",
  ],
  troubleshoot: [
    {
      problem: "Robot Dashboard, Shop Fab and CAD are grey and won't open",
      fix: "They belong to a robot, and none is picked yet (or none exists). Open the projects panel and tap a robot. If the panel says *No projects yet*, ask an admin to create one.",
    },
    {
      problem: "The cards are huge or tiny, or the page is grey",
      fix: "You (or someone on this device) moved the sliders under **Appearance** in the left menu. Drag **Card size** back to about 100%, press **Reset** beside **Card text** and **Colour**, and drag **Grayscale** to the end you like.",
    },
  ],
  related: ["modes-and-teams", "get-help", "search-and-shortcuts"],
});
