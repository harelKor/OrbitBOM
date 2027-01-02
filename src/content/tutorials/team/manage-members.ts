import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/members/ (page.tsx: Join requests, Project requests, Invites; MembersView.tsx tabs, chips, search, lines;
// MemberWindow.tsx, MemberStats.tsx, MemberTeam.tsx, AddPictures.tsx, ProjectTag.tsx, RemoveMember.tsx, CopyLink.tsx; actions.ts),
// src/lib/membership.ts (INVITE_TTL_DAYS), src/app/invite/[token]/route.ts, src/app/pending/page.tsx.
export default tutorial({
  slug: "manage-members",
  category: "team",
  title: "Manage members: join requests, invites and teams",
  summary:
    "Let new people in, send invite links, and open a member to see what they made and set their team, machines, picture and role.",
  who: ["admin"],
  minutes: 3,
  keywords: [
    "members",
    "approve",
    "approve member",
    "new member",
    "join request",
    "deny",
    "invite",
    "invite link",
    "add member",
    "add someone",
    "set team",
    "assign team",
    "change team",
    "subsystem",
    "mentor",
    "make mentor",
    "make admin",
    "remove admin",
    "remove member",
    "kick",
    "who is on the team",
    "project request",
    "project access",
    "member picture",
    "profile picture",
    "member stats",
    "parts made",
  ],
  open: { href: "/members", label: "Open Members" },
  help: ["/members"],
  intro: `**Members** (bottom of the left panel) lists everyone in OrbitParts, one line each, with their team. Pressing a member opens their window, where everything about them is. Every member can open the page; only admins can change things on it.`,
  steps: [
    {
      title: "Approve or deny join requests",
      body: `When someone signs in for the first time, they wait on *Waiting for approval* and show up under **Join requests** at the top of Members.

Press **Approve as Build** or **Approve as CAD** to let them in on that team, or **Deny** if you don't know them. Their waiting page opens the app by itself.

The number beside **Members** in the left panel counts the requests waiting for an admin. To get them on your phone, turn notifications on in **Profile** → **Notifications**.`,
      video: "manage-members/1",
      shot: "PC. Signed in as an admin, open Members with one pending join request; point at the name and email, click Approve as Build; the request moves into the member list.",
    },
    {
      title: "Send an invite link",
      body: `Faster than approving: on the **Invites** tab, press **New invite link**, then **Copy link** and send it to the new member (WhatsApp, email…). When they open it and sign in with Google, they're in at once, no approval needed. They start **read-only** until you give them a team (step 5).

Each link works **once** and expires after **7 days**. **Revoke** cancels a link nobody has used yet.`,
      video: "manage-members/2",
      shot: "PC. Members as admin: open the Invites tab, click New invite link; the new /invite/… row appears with its expiry date; click Copy link (it reads Copied); then click Revoke on an older link.",
    },
    {
      title: "Find a member",
      body: `The chips above the list show one group: **Build Team**, **CAD Team**, **Mentors** or **No team**. The search box narrows it by name, team, subsystem, machine, or words like *admin* and *mentor* (admins can also search emails).`,
      video: "manage-members/3",
      shot: "PC. Members: type “cad” in the member search; the list narrows to CAD Team members; clear it.",
    },
    {
      title: "See what they did",
      body: `Press a member to open their window. It starts with what they did: **Parts made**, **Batches finished**, **Parts released**, **Assembly steps** and **QAs done** (only what they have), the parts they made in each of the last 12 weeks, and their last batches.

Admins and mentors see this for everyone. Every other member sees only their own.`,
      video: "manage-members/4",
      shot: "PC. Members: press a Build Team member; their window opens on the numbers, the 12 weeks and the last batches; close it.",
    },
    {
      title: "Set their team, machines and subsystem",
      body: `In the member's window, the team box is **No team**, **Build Team** or **CAD Team**. It saves as soon as you pick.

- **Build Team**: mark the machines they work on. Shop Fab's Work shows them those first.
- **CAD Team**: a second box picks their **subsystem** (the system they design). It decides which CAD comments count as *open on your system* on their Home's CAD tile.

The team is what a member may change: see [Your team and mode](/tutorials/start/modes-and-teams).`,
      shot: "PC. Members: open a member with No team, pick CAD Team; the subsystem box appears; pick Intake. Then open another member, pick Build Team and mark CNC.",
    },
    {
      title: "Add pictures",
      body: `**Choose picture** in a member's window sets one picture. For many at once, press **Add pictures** above the list and pick all the files: each goes to the member its file is named after, in English or Hebrew. Check the matches, change a wrong one, then save.

Without a picture here, the app shows the one from their Google account, or their initials.`,
      shot: "PC. Members as admin: click Add pictures, pick several files named after members; the matches show; change one; click Save pictures.",
    },
    {
      title: "Mentors and admins",
      body: `Two switches in the member's window:

- **Mentor**: approves or rejects CAD comments the CAD Team ticked off.
- **Admin**: gets **Edit** mode (everything, Settings, deletes) and can manage this page. You can't switch off your own.`,
      video: "manage-members/5",
      shot: "PC. Members: open a member, switch Mentor on (a blue Mentor tag appears beside the name in the list), then off again. Point at Admin without clicking.",
    },
    {
      title: "Remove a member",
      body: `**Remove**, at the bottom of the member's window, takes someone out of OrbitParts. It asks first: their name disappears from part history, comments and stock moves, and that **can't be undone**. For someone who's just leaving a team, set them to **No team** instead.`,
      video: "manage-members/6",
      shot: "PC. Members: open a test member, click Remove; the Remove …? window shows its warning; click Cancel.",
    },
  ],
  tips: [
    "Invite links are the safer way in: only the person you sent it to can use it, and only once.",
    "Members who aren't admins see the list with each person's team, so everyone knows who to ask.",
    "**Project requests** at the top: a Build Team member asks for a project that isn't the team's. **Approve** opens it for that member only, and a tag with its name shows in their window. Press the tag to end the access.",
  ],
  troubleshoot: [
    {
      problem: "No Join requests section",
      fix: "There are no requests waiting (the section shows only when there are), or you're not an admin.",
    },
    {
      problem: "A new member says their invite link doesn't work",
      fix: "They see *That invite link has expired or was already used*. Make a **New invite link**, or approve their request under **Join requests**.",
    },
    {
      problem: "“You can't remove your own admin flag.” / “You can't remove yourself.”",
      fix: "Another admin has to do that for you, so the team is never left without an admin by mistake.",
    },
  ],
  related: ["modes-and-teams", "your-profile"],
});
