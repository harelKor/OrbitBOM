import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/cad-review/ (page.tsx, CadReview.tsx: folds, Isolate,
// ← Robot · whole robot), cad-review/robot/page.tsx and systems/[systemId]/cad-review/page.tsx
// (redirects), src/components/review/ReviewScreen.tsx (PC columns, phone layout, Versions icon,
// "<name> ✕" chip, comments column fold), src/components/dashboard/ModelToggle.tsx,
// src/components/review/RobotSwitch.tsx (Robot A | Robot B), src/components/shell/LeftNav.tsx ("CAD").
export default tutorial({
  slug: "cad-page",
  category: "cad",
  title: "Find your way around the CAD page",
  summary:
    "The CAD page shows the whole robot in 3D with its comments, versions and Design check. Isolate one system to see only its parts and its own version tree.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "cad page",
    "cad review",
    "3d robot",
    "robot in 3d",
    "view the cad",
    "isolate system",
    "one system",
    "whole robot",
    "basepart final",
    "robot a",
    "robot b",
    "versions panel",
    "comments column",
    "layout",
  ],
  open: { href: "/robots/{robot}/cad-review", label: "Open the CAD page" },
  help: ["/robots/*/cad-review?system", "/robots/*/cad-review", "/robots/*/cad-review/robot", "/robots/*/systems/*/cad-review", "/reviews"],
  intro: `**CAD** in the left panel opens the robot's CAD page. Everyone can look and comment; the CAD Team also updates versions and runs the Design check here. Nothing on this page calls Onshape just by looking: the 3D comes from OrbitParts' own copy.`,
  steps: [
    {
      title: "Open CAD from the left panel",
      body: `In the left panel, under the robot, press **CAD**. On a PC the page has three parts:

- **Left**: the robot's name, **+ Add comment**, the **Design check**, then **Whole robot** and one fold per system with its version tree.
- **Middle**: the 3D view, with the view cube top right.
- **Right**: the **Comments** column. Press **›** to fold it into a thin strip, **‹** to bring it back.

Drag the left panel's edge to make it wider; double-click the edge to reset it.`,
      video: "cad-page/1",
      shot: "PC. Demo robot: open the left panel, press CAD; the page loads; point at the left panel, the 3D view and the Comments column in turn; press › to fold the comments and ‹ to bring them back.",
    },
    {
      title: "Isolate one system",
      body: `Each system's fold has an **Isolate** button (*Show only Intake*). The 3D then shows only that system's parts, the comments only its comments, and the left panel its **Update System** button (CAD Team) and **Versions** tree.

Press **← Robot · whole robot** at the top to go back. The address keeps the system (\`?system=…\`), so you can send a teammate a link straight to it.`,
      video: "cad-page/2",
      shot: "PC. Demo robot CAD page: press Isolate on the Intake fold; only Intake shows in 3D and its Versions tree appears; press ← Demo Bot · whole robot to go back.",
    },
    {
      title: "Switch Basepart | Final and Robot A | Robot B",
      body: `When a robot has both models, a **Basepart | Final** switch sits at the top of the 3D view. **Final** is the real assembly the BOM comes from; **Basepart** is the early design. Each has its own comments and versions. See [Start a system from its Basepart](/tutorials/onshape/basepart-final).

Once the season's Robot A is in OrbitParts in 3D, **Robot A | Robot B** sits beside it. It opens the other robot at the same place: the same model, system and view. The **Comments** column then lists both robots' comments, each with its robot's tag; tap one of the other robot's to see it there. The funnel above them can show one robot only.`,
      video: "cad-page/3",
      shot: "PC. CAD page of a robot with both models (demo robot or /dev/cad-review): click Basepart at the top of the 3D view, wait for the model, click Final.",
    },
    {
      title: "On a phone",
      body: `The 3D view fills the screen:

- Top left, the **Versions** button slides in the panel (Basepart | Final, Robot A | Robot B, Design Review, the version trees).
- An isolated system shows as a chip with **✕**: tap it to go back to the whole robot.
- **+ Add comment** is at the bottom.
- Comments open full screen; tap their header to close them.`,
      video: "cad-page/4",
      shot: "Phone. Demo robot CAD page: tap the Versions button top left, the panel slides in; tap Isolate on Intake; close the panel; point at the Intake ✕ chip and tap it to go back; tap + Add comment and close it.",
      phone: true,
    },
  ],
  tips: [
    "Old links to a system's own CAD page still work: they open this page with that system isolated.",
    "Hover a part to see its name; *Placed in CAD, not on the BOM* means the part is in the assembly but isn't one of the BOM's parts.",
  ],
  troubleshoot: [
    {
      problem: "“The 3D view shows here once the robot's 3D model is exported…”",
      fix: "The robot's 3D was never built. A CAD Team member presses **Update 3D model** on the robot page once.",
    },
    {
      problem: "“The 3D model couldn't load.”",
      fix: "Press **Retry**. If it keeps failing, reload the page; a weak shop Wi-Fi is the usual cause.",
    },
    {
      problem: "There's no Basepart | Final switch",
      fix: "It only shows when the robot has both models. A robot with no Basepart only has its Final.",
    },
    {
      problem: "There's no Robot A | Robot B switch",
      fix: "It shows once both robots of the season are in **Projects**, none of them in Old, and Robot A has a 3D model from Onshape.",
    },
  ],
  related: ["cad-3d-view", "cad-comments", "cad-versions", "design-check"],
});
