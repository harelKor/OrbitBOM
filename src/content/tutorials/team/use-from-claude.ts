import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/profile/McpTokens.tsx (Create connector link, shown once, Claude steps,
// Revoke), src/app/api/mcp/[[...token]]/route.ts (instructions, invalid token message),
// src/lib/mcp/registry.ts (preview → confirm_token → apply, more than 50 parts needs confirm_large,
// ai_name, AI logs), src/lib/mcp/confirm.ts (15-minute token), src/lib/mcp/tools.ts (the member's
// mode), src/lib/mcp/toolsets/ (what Claude can do; To Review for set-ups), src/lib/mode.ts (DENIED).
export default tutorial({
  slug: "use-from-claude",
  category: "team",
  title: "Use OrbitParts from your own Claude",
  summary:
    "Connect OrbitParts to your own Claude, then ask it in plain words to find parts, set up materials and machines, fill in inventory and more. Claude shows every change first and does it only after you agree.",
  who: ["everyone"],
  minutes: 4,
  keywords: [
    "claude",
    "ai",
    "mcp",
    "connector",
    "custom connector",
    "connector link",
    "token",
    "mcp token",
    "chatbot",
    "assistant",
    "prompt",
    "automate",
    "bulk changes with ai",
    "claude desktop",
    "revoke token",
  ],
  open: { href: "/profile", label: "Make a connector link on Profile" },
  intro: `OrbitParts has a connector for **Claude** (Anthropic's AI assistant). Once you add it to your own Claude, you can ask things like *Which parts in Drivetrain still have no machine?* or *Set CNC as Process 1 for every 5 mm aluminum plate in Drivetrain*, and Claude reads and changes OrbitParts for you.

Claude works **as you**: it can change only what your team can change in the app, and every change it makes is listed on **AI logs**.`,
  steps: [
    {
      title: "Make your connector link",
      body: `On **Profile**, find **Use OrbitParts from Claude**. Type a label you'll recognise (for example *My laptop*) and press **Create connector link**.

Press **Copy** right away: the link is shown **only once**, and anyone who has it can edit the BOM as you. Keep it to yourself.`,
      video: "use-from-claude/1",
      shot: "PC. Profile: scroll to Use OrbitParts from Claude, type “My laptop” in the label box, click Create connector link; the green box shows the link; click Copy (it reads Copied). Blur the link itself in the video.",
    },
    {
      title: "Add it to Claude",
      body: `1. In Claude (on the web or the desktop app), open **Settings → Connectors → Add custom connector**.
2. Name it **OrbitParts** and paste your link as the URL. Leave the OAuth fields empty.
3. In a chat, turn **OrbitParts** on from the tools menu.

Start with a question that only reads, like *Which parts in Intake are still Not Started?*`,
      video: "use-from-claude/2",
      shot: "claude.ai (not the local site): Settings → Connectors → Add custom connector; type OrbitParts, paste a placeholder link, Add. In a new chat, open the tools menu and switch OrbitParts on. Blur the link.",
    },
    {
      title: "Ask for a change, check the preview",
      body: `Ask in plain words, for example *Set the material of every 1/8" plate in Intake to 6061 aluminum*.

Claude never changes anything straight away. It first gets a **preview** of exactly which parts would change and how, and shows it to you. Read it.`,
      video: "use-from-claude/3",
      shot: "claude.ai with the OrbitParts connector on: type a material change for Intake; Claude answers with the preview list of parts and their old → new material and asks whether to apply it.",
    },
    {
      title: "Say yes to apply it",
      body: `Only when you agree does Claude apply the change, with a one-time code from the preview. The code lasts 15 minutes and fits only that exact change; anything different needs a new preview. A change to more than 50 parts needs one more clear yes from you.

Some changes then wait in **AI review** for the part's designer to approve: set-ups of parts' materials and processes, and edits to existing inventory items. New inventory items are added at once.`,
      video: "use-from-claude/4",
      shot: "claude.ai: reply “yes, apply it”; Claude applies and reports the number of parts changed. Then switch to OrbitParts (local) and open AI logs: the run is at the top.",
    },
    {
      title: "Check it and undo it if needed",
      body: `Every change Claude applies shows on **AI logs** (left panel), with Claude's name, your name, and each field's old → new value. To take it back, ask Claude to undo it, or press **Revert change** on its row there. See [Check what Claude changed](/tutorials/team/ai-logs).`,
      video: "use-from-claude/5",
      shot: "PC. AI logs: open the newest row to show each part's field old → new; point at Revert change.",
    },
    {
      title: "Lost a laptop? Revoke the link",
      body: `Your links are listed under the box, each with when it was made and last used. **Revoke** stops one at once; make a new link for the next device.`,
      video: "use-from-claude/6",
      shot: "PC. Profile: in the list of connector links, click Revoke on an old one, confirm Revoke; the row disappears.",
    },
  ],
  tips: [
    "Ask Claude to read first and change second: *Show me the parts in Shooter without a material* before *Set them all to 6061*.",
    "Claude can also look up COTS parts' product links and prices, fill in inventory specs, link BOM parts to inventory items, tick assembly steps and suggest what to check at a part's QA (*What should we check on the parts of Intake?*), always within your team's rights.",
    "Claude can comment on the CAD page too: *Review Intake and comment what you find*, or *Sum up this Slack talk on Robot B*. Its comments show as **Claude**, with who asked, and you answer them like anyone's.",
  ],
  troubleshoot: [
    {
      problem: "“Invalid or revoked OrbitParts token. Make a new one on your profile page.”",
      fix: "The link was revoked or mistyped. Create a new connector link on **Profile** and replace the URL in Claude's connector settings.",
    },
    {
      problem: "“Ask an admin to put you on a team (Build or CAD) to make changes.”",
      fix: "Claude has your rights, and you're read-only. Ask an admin to set your team on **Members**.",
    },
    {
      problem: "“The confirm_token doesn't match these arguments or has expired. Preview again.”",
      fix: "More than 15 minutes passed, or the change asked for isn't exactly the one previewed. Tell Claude to preview again, check it, and say yes.",
    },
    {
      problem: "Claude says “Only the CAD Team can …”",
      fix: "That tool needs the same team as the button in the app. Ask a CAD member to do it from their Claude, or in the app.",
    },
  ],
  related: ["ai-logs", "your-profile"],
});
