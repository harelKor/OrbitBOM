import { tutorial } from "@/lib/tutorials/types";

// Sources: src/config/onshapeBudget.ts (25,000 a year, each day's share by season
// weight, 2,000 kept for updates from 1 March, automatic work stops at 60% of a day and 90% of the
// year), src/config/callCosts.ts (costHint
// popups, what costs what), src/lib/onshape/client.ts (TeamBudgetError,
// RateLimitError, QuotaError messages), src/app/(app)/profile/page.tsx (the counts).
export default tutorial({
  slug: "onshape-calls",
  category: "onshape",
  title: "Onshape calls: the team's budget",
  summary:
    "Every time OrbitParts reads Onshape it spends a call from a budget the whole team shares. Here's how much there is, how to see what a button costs, and how to save calls.",
  who: ["cad", "admin"],
  minutes: 3,
  keywords: [
    "onshape calls",
    "api calls",
    "budget",
    "limit",
    "quota",
    "allowance",
    "cost",
    "how many calls",
    "calls left",
    "out of calls",
    "rate limit",
    "too many requests",
    "save calls",
  ],
  open: { href: "/profile", label: "See today's calls on your profile" },
  intro: `Onshape lets the team's OrbitParts app make about **25,000 calls a year**, shared by everyone. A call is one question OrbitParts asks Onshape: "what's in this assembly?", "send me this part's 3D file". When they run out, Update BOM, previews and exports stop for the whole team until the year renews.

So OrbitParts counts every call and gives each day its share, by the season:

- **January from kickoff** gets the biggest days: about 910 calls a day in CAD week (16 to 23 January) and about 330 on the days around it. February days get about 130, competition days in March and April about 65, and the rest of the year about 20.
- **Quiet days save calls**: what isn't used goes to the days after it, so the numbers move a little every day.
- **Automatic work** (new part pictures, 3D previews) stops at 60% of the day, and for the rest of the year from 90% used, so what members press still works.
- **Update BOM and Update CAD** can go past the day's share, up to 1,500 calls a day, and the 3D they rebuild goes with them. The year's last 2,000 calls are kept for them too, from 1 March on, so competitions never run dry.
- **Admins** can press **Allow 300 more today** on their profile when a day needs it. The days after it get that much less.
- **You** have no limit of your own: one CAD lead can do the whole team's updates.

> Looking costs nothing. The CAD page, the 3D views, comments, versions already kept, part pictures and files already downloaded once are all read from OrbitParts' own copy, not from Onshape.`,
  steps: [
    {
      title: "See how many are used",
      body: `Open **Profile** from the bottom of the left panel. The **Onshape** box says *Team: 120 of 912 Onshape calls today · 2,340 of 25,000 this year*, and how many of today's calls were yours. The year number turns orange from 75% used.`,
      video: "onshape-calls/1",
      shot: "PC. Profile page: scroll to the Onshape box and point at the Team … calls today · … this year line, then at the Connected line with your own count.",
    },
    {
      title: "Check a button's cost before you press it",
      body: `Buttons that call Onshape show their cost when you hover them on a PC, or hold them on a phone: for example *≈ 3–12 Onshape calls · +1 per changed Part Studio* on **Update BOM**. A Part Studio that didn't change since the last read costs nothing.`,
      video: "onshape-calls/2",
      shot: "PC. Demo system page: hover Update System until the cost popup shows; move to a part card's download menu and hover STEP until its popup shows (free when already exported).",
    },
    {
      title: "Save calls when you update",
      body: `- Press **Update BOM** or **Update CAD** once, after a real change, not again and again to see if something moved.
- In the Commit window, untick **Update the 3D views and pictures too** when only the BOM and its files need to change: the 3D catches up on a later update.
- Commit several changes together instead of one at a time.
- Downloads are free once a file has been made: the second STEP of the same part costs nothing.`,
      video: "onshape-calls/3",
      shot: "PC. Demo system page with changes waiting: click the N changes waiting in Onshape chip; in the Commit window hover Commit changes (cost popup), untick Update the 3D views and pictures too, hover Commit changes again so the lower cost shows; close the window.",
    },
  ],
  tips: [
    "Everyone connects their own Onshape account on **Profile**, because Onshape opens only what that account may see. The calls themselves come out of the one budget everyone shares.",
    "The server's log counts each flow's real calls, so the cost popups get corrected over time. They're estimates, not promises.",
  ],
  troubleshoot: [
    {
      problem: "“The team reached today's Onshape calls…”",
      fix: "The whole team's share for today is used, so another member's account won't help. Update BOM and Update CAD still work, up to 1,500 calls a day. The rest waits for tomorrow (UTC), or for an admin to press **Allow 300 more today** on their profile.",
    },
    {
      problem: "“The team's Onshape calls for today are kept for Update BOM, so new thumbnails and previews wait until tomorrow.”",
      fix: "Nothing is wrong: pictures and previews pause so Update BOM keeps working. They catch up the next day.",
    },
    {
      problem: "“The team has used most of this year's Onshape calls…” or “…has used this year's Onshape calls”",
      fix: "Tell an admin. Only press what's really needed until the allowance renews.",
    },
    {
      problem: "“The rest of this year's Onshape calls are kept for Update BOM and Update CAD from 1 March on.”",
      fix: "Only those two still work, and only from 1 March. Exports, inserts and rebuilds wait until the year renews; tell an admin.",
    },
    {
      problem: "“Onshape stopped answering: OrbitParts's Onshape app has used up its yearly API allowance…”",
      fix: "Onshape itself says the year is used up, whatever OrbitParts counted. OrbitParts stops calling it and tries again every hour. Tell an admin: only the allowance's owner in Onshape can raise it.",
    },
    {
      problem: "“Onshape is getting too many requests right now. Try again in a minute.”",
      fix: "That's Onshape's own short speed limit, not the budget. Wait a minute and try again.",
    },
    {
      problem: "“Onshape didn't answer. Try again in a minute…”",
      fix: "Onshape is slow or down. Check status.onshape.com and try again later.",
    },
  ],
  related: ["sync-system", "update-cad"],
});
