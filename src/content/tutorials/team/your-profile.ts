import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/profile/ (page.tsx: TeamBadges, Onshape section and its messages,
// "Use OrbitParts from Claude"; NameForm.tsx Rename; actions.ts renameSelf / setOwnTeam /
// disconnectOnshape), src/components/teams/TeamPicker.tsx (admins), src/config/teams.ts,
// src/config/onshapeBudget.ts.
export default tutorial({
  slug: "your-profile",
  category: "team",
  title: "Your profile: name, team and Onshape",
  summary:
    "Change the name the team sees, check which team you're on, connect your Onshape account and see how many Onshape calls the team has used.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "profile",
    "my profile",
    "my name",
    "change my name",
    "rename myself",
    "display name",
    "my team",
    "which team am i on",
    "unassigned",
    "connect onshape",
    "onshape account",
    "disconnect onshape",
    "onshape calls",
    "api calls",
    "budget",
    "sign out",
    "log out",
  ],
  open: { href: "/profile", label: "Open Profile" },
  help: ["/profile"],
  steps: [
    {
      title: "Open your profile",
      body: `Open the left panel (☰) and press **Profile** at the bottom. Your name and email are at the top. **Sign out** is beside them.`,
      video: "your-profile/1",
      shot: "Phone. Open ☰, tap Profile at the bottom; the profile page opens with the name and email.",
      phone: true,
    },
    {
      title: "Change your name",
      body: `Press **Rename** beside your name, type the name the team should see (Hebrew is fine), and press **Save**. It changes everywhere: on parts you worked on, comments, batches and Members.`,
      video: "your-profile/2",
      shot: "Phone. On Profile tap Rename, clear the box, type “Noa K.”, tap Save; the heading shows the new name.",
      phone: true,
    },
    {
      title: "Check your team",
      body: `The **Team** box shows **Build Team**, **CAD Team** (with your subsystem) or **Unassigned**. An admin sets it on the Members page; until then you're read-only.

Admins pick their own team here instead, from the **Build Team** and **CAD Team** boxes (tap the picked one again to clear it).`,
      video: "your-profile/3",
      shot: "Phone. Profile of a CAD Team member: zoom on the Team box showing CAD Team and “Demo Bot · Intake”, and the line “An admin sets your team on the Members page.”",
      phone: true,
    },
    {
      title: "Connect Onshape (CAD Team)",
      body: `Under **Onshape**, press **Connect Onshape** and allow OrbitParts on Onshape's page. You come back to Profile with *Onshape is connected*.

You need this to update BOMs from Onshape: syncs you start run on your own account, and their calls come out of the one allowance the team shares. **Disconnect** removes the link.

Build Team: no need to connect. Once an admin has pressed **Let members without Onshape use mine** on their own Profile, files, 3D shapes and batch layouts (also in Onshape) work through that account.`,
      video: "your-profile/4",
      shot: "PC. Profile: scroll to Onshape, point at the team's calls line, click Connect Onshape (cut before Onshape's page); then a second take back on Profile showing the green “Onshape is connected.” note and Disconnect.",
    },
    {
      title: "Watch the team's Onshape calls",
      body: `The Onshape box also shows the whole team's use: **calls today** and **this year**, out of the yearly allowance the team shares. The year's number turns orange past three quarters. When it runs low, automatic work (pictures, previews) stops first, so syncs keep working.`,
      video: "your-profile/5",
      shot: "PC. Profile's Onshape box: zoom on “Team: N of … Onshape calls today · N of … this year”.",
    },
  ],
  tips: [
    "The last box, **Use OrbitParts from Claude**, is for driving the app from your own Claude: see [Use OrbitParts from your own Claude](/tutorials/team/use-from-claude).",
    "Never give your Onshape password to a teammate. Members without an account work through an admin's, which the app keeps to itself.",
  ],
  troubleshoot: [
    {
      problem: "“Onshape didn't allow the connection.”",
      fix: "OrbitParts must be allowed for the team's Onshape Enterprise. Ask an admin to check it in Onshape, then press **Connect Onshape** again.",
    },
    {
      problem: "“The Onshape sign-in took too long or was opened in another browser.”",
      fix: "Press **Connect Onshape** again and finish Onshape's page in the same browser, without waiting.",
    },
    {
      problem: "“Connecting Onshape didn't work. Please try again.”",
      fix: "Try again in a minute. If it keeps failing, tell an admin.",
    },
    {
      problem: "“Enter a name.”",
      fix: "The name can't be empty. Type at least one letter, then **Save**.",
    },
  ],
  related: ["use-from-claude", "modes-and-teams", "sync-system"],
});
