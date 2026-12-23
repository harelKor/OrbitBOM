import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/new/ (page.tsx, NewRobotForm.tsx), src/app/(app)/robots/actions.ts
// (createRobot, createSystem: manage), src/app/(app)/robots/[robotId]/NewSystemButton.tsx,
// RobotSettings.tsx, systems/[systemId]/SystemSettings.tsx, src/components/shell/RobotSwitcher.tsx.
export default tutorial({
  slug: "new-robot",
  category: "bom",
  title: "Create a robot and its systems",
  summary:
    "Start a new season's robot, give it systems (Drivetrain, Intake…), and change or delete them later from their settings gear. Admins only.",
  who: ["admin"],
  minutes: 3,
  keywords: [
    "new robot",
    "create robot",
    "add robot",
    "new season",
    "new system",
    "add system",
    "create system",
    "subsystem",
    "robot settings",
    "system settings",
    "rename robot",
    "rename system",
    "delete robot",
    "delete system",
    "build team project",
    "old projects",
    "follow onshape versions",
    "main assembly",
  ],
  open: { href: "/robots/new", label: "Open New project" },
  help: ["/robots/new"],
  intro: `A **robot** is one season's robot (for example *Blitzer*). It is split into **systems**, one per Onshape assembly: Drivetrain, Intake, Climber… Each system gets its parts from Onshape.

> Creating, renaming and deleting robots and systems needs **Edit** mode (admins).`,
  steps: [
    {
      title: "Press + New project",
      body: `In Edit mode, the **Projects** panel on the right has **+ New project** at its top. Press it: the **New project** page opens.`,
      video: "new-robot/1",
      shot: "PC, admin in Edit mode. Projects panel open on the right: click + New robot at its top; the New robot page opens.",
    },
    {
      title: "Name it and create it",
      body: `Fill in:

- **Kind**: **Robot A** (the competition robot, the only one whose parts can need spares), **Robot B**, **Project** (no systems: its parts come straight from its one Onshape assembly) or **Practice**.
- **Name**, for example *Blitzer*.
- **Competition year** (next year is filled in for you).
- **Main assembly URL** (optional): the robot's top Onshape assembly. You can leave it empty and add it later.

Press **Create project**. It shows in the Projects panel, in the **CAD** phase.`,
      video: "new-robot/2",
      shot: `PC. New robot page: type "Demo Bot 2" in Robot name, leave the year, leave Main assembly URL empty, click Create robot; the robot appears in the Projects panel.`,
    },
    {
      title: "Add its systems",
      body: `Pick the new robot in the Projects panel. Under it, beside its systems, press **+ Add system**. In the **New system** window type the **System name** (for example *Drivetrain*). Paste the **System assembly URL** if you have it, or leave it empty. Press **Create system**.

Most teams skip this step: the CAD Team creates a system straight from Onshape when they sync it the first time, with **New system…** in the OrbitBOM panel. See [Link and sync a system from Onshape](/tutorials/onshape/sync-system).`,
      video: "new-robot/3",
      shot: `PC. Projects panel with the new robot picked: click + Add system, type "Drivetrain", click Create system; the system tile appears under the robot.`,
    },
    {
      title: "Change a robot or system later: the gear",
      body: `In Edit mode each robot card and each system tile has a small **gear** in its corner.

- **Robot settings**: **Name**, **Year**, the **Main assembly** link, the **Phase** (CAD, FAB, Assembly, Playing: it changes the dashboard's boxes), **Make it the Build Team's project**, the **Kind**, **Move to Old** to tidy old robots away, and **Delete robot**.
- **System settings**: **Name**, the **Onshape assembly** link, and **Follow Onshape versions**: when ticked, the system's changes show up only when the CAD document gets a new Onshape version, not on every edit. Then **Delete system**.

Press **Save** after changing a field.`,
      video: "new-robot/4",
      shot: "PC, Edit mode. Click the gear on a robot card to show Robot settings, close; click the gear on a system tile to show System settings, tick Follow Onshape versions, Save.",
    },
  ],
  tips: [
    "Deleting a robot or a system isn't forever: it stays in **Settings → Recently deleted** for 30 days, and an admin can bring it back from there.",
    "Old seasons' robots go into **Old**, at the bottom of the Projects panel, with **Move to Old** in their gear. They're left out of pickers and of the app's background work.",
    "**Make it the Build Team's project** (one at a time): it opens by itself for the Build Team, and the other projects are dimmed for them. A member who needs another one asks for it there, and you answer on [Members](/tutorials/team/manage-members). Press it again to open every project to them.",
  ],
  troubleshoot: [
    {
      problem: "I don't see + New project or the gears",
      fix: "They show only in **Edit** mode, which only admins have. Admins: check the mode picker isn't on CAD or Build.",
    },
    {
      problem: "The new system has no parts",
      fix: "A system gets its parts when the CAD Team syncs it from Onshape. See [Link and sync a system from Onshape](/tutorials/onshape/sync-system).",
    },
  ],
  related: ["robot-dashboard", "sync-system", "system-bom"],
});
