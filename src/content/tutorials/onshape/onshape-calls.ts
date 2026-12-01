import { tutorial } from "@/lib/tutorials/types";

// Sources: src/config/onshapeBudget.ts (10,000 a year, 500 a day for the team, 400 per member,
// automatic work stops at 60% of a day and 90% of the year), src/config/callCosts.ts (costHint
// popups, what costs what), src/lib/onshape/client.ts (BudgetError, TeamBudgetError,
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
  intro: `Onshape lets the team's OrbitParts app make about **10,000 calls a year**, shared by everyone. A call is one question OrbitParts asks Onshape: "what's in this assembly?", "send me this part's 3D file". When they run out, Update BOM, previews and exports stop for the whole team until the year renews.

So OrbitParts counts every call and stops itself early:

- **The team**: 500 calls a day. Automatic work (new part pictures, 3D previews) stops at 60% of that, so what members press still works.
- **You**: 400 calls a day on your own Onshape account.
- **The year**: from 90% used, automatic work stops for the rest of the year.

> Looking costs nothing. The CAD page, the 3D views, comments, versions already kept, part pictures and files already downloaded once are all read from OrbitParts' own copy, not from Onshape.`,
  steps: [
    {
      title: "See how many are used",
      body: `Open **Profile** from the bottom of the left panel. The **Onshape** box says *Team: 120 of 500 Onshape calls today · 2,340 of 10,000 this year*, and how many your own account used today. The year number turns orange from 75% used.`,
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
    "Everyone connects their own Onshape account on **Profile**, so your 400 a day are yours: a teammate's big sync doesn't use them.",
    "The server's log counts each flow's real calls, so the cost popups get corrected over time. They're estimates, not promises.",
  ],
  troubleshoot: [
    {
      problem: "“Your Onshape account reached today's 400-call budget. Try again tomorrow.”",
      fix: "Your own account is done for today. A teammate on the CAD Team with calls left can press the button instead.",
    },
    {
      problem: "“The team reached today's Onshape call limit. Try again tomorrow.”",
      fix: "The whole team's daily share is used. Wait for tomorrow (UTC); ask an admin if it's urgent before a competition.",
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
