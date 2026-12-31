import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/factory/page.tsx (boxes, Zivudim packs first) and
// [factoryId]/page.tsx, src/components/factory/AreaBoxes.tsx, FactoryView.tsx (Released, ＋ Pack,
// Packs, In Stock 30 days, byMaterial), FactoryStatusButton.tsx, src/components/fab/BatchCard.tsx
// (pack: one zip download, Delete pack), src/config/machines.ts (FACTORY_FAB_MACHINES, Hadasa on
// Shop Fab, packsByMaterial), src/config/statuses.ts (FACTORY_STATUSES, In Factory),
// src/components/shell/mode.ts (FACTORY_BUILD_STATUSES; CAD only Released), src/lib/factory/autoPack.ts.
export default tutorial({
  slug: "factory-fab",
  category: "fab",
  title: "Send parts to a partner factory (Factory Fab)",
  summary:
    "Parts made by partner factories (Zivudim, Beth El, ARAN, PCBway) are on Factory Fab: pack the released parts, send the factory one zip of files, and track each pack until it's on the shelf.",
  who: ["build"],
  minutes: 3,
  keywords: [
    "factory fab",
    "factory",
    "partner",
    "outsourced",
    "sent out",
    "zivudim",
    "beth el",
    "aran",
    "pcbway",
    "in factory",
    "at factory",
    "pack",
    "zip",
    "send files to factory",
    "external manufacturing",
  ],
  open: { href: "/robots/{robot}/factory", label: "Open Factory Fab" },
  help: ["/robots/*/factory/*", "/robots/*/factory"],
  intro: `Some parts are made outside the team. Their machine is a partner factory, so they skip Shop Fab and show on **Factory Fab**, one page per factory, with just a few statuses: **Released** → **In Factory** → **Ready QA** → **In Stock**.

> Hadasa is a factory too, but its parts are worked like an in-house machine, on [Shop Fab](/tutorials/fab/shop-fab-batches).`,
  steps: [
    {
      title: "Open Factory Fab and pick the factory",
      body: `In the left panel, open **Factory Fab** (its arrow lists each factory with a count). Each factory has a big box: how many parts wait there, how many are released and how many packs are open. Tap one.`,
      video: "factory-fab/1",
      shot: "Phone. Left panel → Factory Fab; the page shows Zivudim, ARAN, PCBway, Beth El boxes; tap Beth El.",
      phone: true,
    },
    {
      title: "Pack the released parts",
      body: `Press **＋ Pack**, tap the **Released** cards going out together, keep **New pack** (or pick an open pack) and press **✓ Create pack**. The pack shows under **Packs**.

**Zivudim** packs by itself: its released parts are put in one pack per material when the page opens, so there's no ＋ Pack there.`,
      video: "factory-fab/2",
      shot: "PC. Beth El page: press ＋ Pack, tap two Released cards, press ✓ Create pack; then open the Zivudim page to show packs named by material.",
    },
    {
      title: "Download the pack for the factory",
      body: `Tap the pack's **download** icon: one zip of every part's file in the format that factory takes, each file named with how many to make. Send that zip to the factory.

The app then asks **Sent to Zivudim?** (or whichever factory it is). **Yes, sent** moves the parts to **In Factory**. **Not yet** leaves the question as a yellow button in the open pack. Parts released after you downloaded a Zivudim pack start a new one.`,
      video: "factory-fab/3",
      shot: "PC. On the pack card click the download icon; the zip downloads; open it to show the file names with quantities.",
    },
    {
      title: "Track the pack with its status button",
      body: `Tap the pack's wide status button and pick:

1. **In Factory** when the factory has it.
2. **Ready QA** when it's back in the shop, for the CAD Team to check.
3. It goes **In Stock** once every line of its QA checklist passed. Only an admin sets In Stock without that check.

The open pack keeps what was sent. When a delivery comes, press **What came?**: **All of it came**, or how many of each. A part that's all here moves to **Ready QA**; the rest stays In Factory. If CAD changes a part after it was sent, the pack says so in red.

A pack whose parts are all In Stock moves to the folded **In Stock** section for 30 days.`,
      video: "factory-fab/4",
      shot: "Phone. Tap the pack's big status button, pick In Factory; later pick Ready QA; a CAD member approves its QA and the pack moves to In Stock.",
      phone: true,
    },
  ],
  tips: [
    "Tap a pack to open it: each part has its own status button, so one late part can stay In Factory while the rest come back.",
    "**Remove from pack** under a part (in an open pack) takes it out; **Delete pack** removes the pack and leaves its parts as they are.",
    "The CAD Team can only release factory parts; the Build Team moves them on from there.",
  ],
  troubleshoot: [
    {
      problem: "“The Build Team can set Released, In Factory, Ready QA on factory parts.”",
      fix: "Factory parts use only those statuses. For **In Stock**, move the part to **Ready QA**: approving its QA puts it there.",
    },
    {
      problem: "A part I expected isn't on the factory's page",
      fix: "Its machine isn't that factory, or it isn't released yet. Check the part's process in its part window, and its status on the BOM.",
    },
  ],
  related: ["print-parts", "shop-fab-batches"],
});
