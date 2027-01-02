import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/shell/mode.ts (modes, capabilities, status rules), ModeContext.tsx
// (ModeToggle, ReadOnlyNote), src/lib/mode.ts (DENIED messages), src/app/login/, src/app/pending/page.tsx,
// src/app/invite/[token]/route.ts, src/app/(app)/profile/page.tsx (TeamBadges), src/config/teams.ts.
export default tutorial({
  slug: "modes-and-teams",
  category: "start",
  title: "Your team and mode: what you can change",
  summary:
    "How you get into OrbitParts, and what your team (Build Team, CAD Team or none yet) lets you change. Admins also switch between Edit, CAD and Build.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "mode",
    "modes",
    "team",
    "build team",
    "cad team",
    "edit mode",
    "read only",
    "read-only",
    "can't change anything",
    "cannot edit",
    "greyed out",
    "permissions",
    "roles",
    "allowed",
    "sign in",
    "log in",
    "login",
    "join",
    "waiting for approval",
    "pending",
    "approved",
    "google account",
    "switch mode",
  ],
  open: { href: "/profile", label: "See your team on Profile" },
  intro: `Everyone can look at the projects they work on, and at all of Orders and Inventory. On the Build Team that's the team's own project; another one opens when you press **Request access** and an admin approves. What you can **change** depends on your **team**, which an admin sets. Admins have one more switch, the **mode**, to see the app the way each team sees it.`,
  steps: [
    {
      title: "Sign in and get approved",
      body: `Open the site and press **Sign in with Google** with your team Google account.

The first time, you see **Waiting for approval**: an admin has to let you in on the **Members** page. If an admin sent you an **invite link**, open it instead: it lets you in right away. Each link works once and lasts 7 days.`,
      video: "modes-and-teams/1",
      shot: "Phone. The sign-in page: tap Sign in with Google (cut the Google screen), land on Waiting for approval with the signed-in email. Then show a second take opening an invite link that lands on Home.",
      phone: true,
    },
    {
      title: "Read-only until you're on a team",
      body: `Once you're in, you can look around, but until an admin puts you on a team the app is **read-only**. A note at the top of the pages says so: *You can look but not change anything yet*.

Check your team on **Profile** (bottom of the left panel): it shows **Build Team**, **CAD Team** or **Unassigned**. Only an admin can change it, on **Members**.`,
      video: "modes-and-teams/2",
      shot: "Phone. Signed in as a member with no team: show the read-only note at the top of the robot dashboard, open ☰ → Profile, zoom on the Team badge reading Unassigned and the line under it.",
      phone: true,
    },
    {
      title: "Build Team: the shop side",
      body: `The Build Team makes and tracks parts. You can:

- move parts through the shop: **Released**, **In Process**, **Post Processing**, **Ready QA**, or send one back to **Reproduction** or **Secondary Production** with a reason;
- count parts made, set materials, machines, quantities and notes;
- make batches on **Shop Fab**, work **3D Printing** and **Factory Fab** parts;
- add and edit inventory items, move stock, order parts, tick assembly steps.

Only the CAD Team syncs from Onshape.`,
      video: "modes-and-teams/3",
      shot: "PC. As a Build Team member on Shop Fab: open a part's status menu to show the four Build statuses (Released, In Process 1, Post Processing, Ready QA), close it.",
    },
    {
      title: "CAD Team: the design side",
      body: `The CAD Team owns the design. You can:

- sync systems from Onshape and commit BOM versions;
- **Release** parts (the menu says **Released**; a checklist comes first), or send them to **Reproduction** or **Secondary Production** with a note saying why;
- check parts in **Ready QA** and approve them to **In Stock**;
- change a part's type (COTS, In-House), bulk edit, merge and add parts;
- make drawings, write assembly steps and run the Design check.

You can also count parts made, set materials, machines, quantities and notes, make batches, and do everything the Build Team does with inventory and orders. Your status menu is the one difference: Release, Reproduction and Secondary Production (on 3D printed parts, the print statuses too; on bought parts, the Order List's).`,
      video: "modes-and-teams/4",
      shot: "PC. As a CAD Team member on a system page: open a part's status menu (Release, Reproduction, Secondary Production show), close it; point at Bulk edit at the top.",
    },
    {
      title: "Admins: Edit, CAD or Build",
      body: `Admins see **Edit | CAD | Build** in the top bar.

- **Edit** can do everything: any status, deletes, robot and system settings, **Settings**, reverting other people's changes.
- **CAD** and **Build** show the app exactly as that team sees it, with only their buttons. Use them to check what a team member sees, or to work without deleting things by mistake.

The choice is kept on this device until you switch again.`,
      video: "modes-and-teams/5",
      shot: "PC. Signed in as an admin on a system page in Edit: click Build in the top bar (the page reloads with fewer buttons), then CAD, then Edit again; Settings appears and disappears in the left panel.",
    },
    {
      title: "Mentors",
      body: `An admin can also mark a member as a **Mentor**. Mentors approve or reject CAD comments the CAD Team has ticked off on the CAD page, and the **CAD** tile on Home counts how many wait for them. Being a mentor doesn't change your team.`,
      video: "modes-and-teams/6",
      shot: "PC. Signed in as a mentor on Home: zoom on the CAD tile's orange badge reading “2 to approve”, click it, the CAD page opens.",
    },
  ],
  tips: [
    "Every button checks your team again on the server, so a button you can't use is either hidden or tells you why when pressed.",
    "Your team also decides where the Pages & features search sends you: pages your team can't use don't show up.",
  ],
  troubleshoot: [
    {
      problem: "“Ask an admin to put you on a team (Build or CAD) to make changes.”",
      fix: "You're read-only. Ask an admin to set your team on **Members**; the page changes as soon as they do.",
    },
    {
      problem: "“Only the CAD Team can …” (sync, drawings, review, bulk edit, assembly steps…)",
      fix: "That button is for the CAD Team. Ask a CAD member, or an admin if you should be on the CAD Team.",
    },
    {
      problem: "“Only an admin in Edit mode can do this.”",
      fix: "Admins: switch the top bar to **Edit**. Everyone else: ask an admin.",
    },
    {
      problem: "“That invite link has expired or was already used.”",
      fix: "Each invite link works once and lasts 7 days. Ask an admin for a new one, or wait for them to approve your request on **Members**.",
    },
    {
      problem: "“Request declined”",
      fix: "An admin said no to your request. Talk to a team admin and ask for an invite link.",
    },
  ],
  related: ["app-tour", "manage-members", "statuses-explained"],
});
