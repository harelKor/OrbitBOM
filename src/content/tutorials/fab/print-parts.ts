import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/robots/[robotId]/printing/page.tsx and [printerId]/page.tsx,
// src/components/factory/AreaBoxes.tsx (box: queue, released, packs), FactoryView.tsx (Released,
// ＋ Pack bar, Packs, In Stock 30 days), FactoryStatusButton.tsx (big status button, Release
// checklist and Reproduction reason for CAD), src/components/fab/BatchCard.tsx (pack card: download
// each file, Delete pack, Remove from pack), src/config/machines.ts (PRINTERS), src/config/statuses.ts
// (PRINT_STATUSES, Sliced / Printing labels), src/components/shell/mode.ts (PRINT_WORK_STATUSES).
export default tutorial({
  slug: "print-parts",
  category: "fab",
  title: "Print parts on the team's 3D printers",
  summary:
    "3D Printing has a page for the Bambu printers and one for the Markforged. Group released parts into a pack, pick its printer, download their files, and move them from Sliced to Printing to the shelf.",
  who: ["build", "cad"],
  minutes: 3,
  keywords: [
    "3d printing",
    "3d print",
    "printer",
    "print parts",
    "bambu",
    "markforged",
    "h2d",
    "p2s",
    "a1",
    "which printer",
    "stl",
    "pack",
    "create pack",
    "sliced",
    "slice",
    "printing",
    "filament",
    "reprint",
    "reproduction",
  ],
  open: { href: "/robots/{robot}/printing", label: "Open 3D Printing" },
  help: ["/robots/*/printing/*", "/robots/*/printing"],
  intro: `Parts whose machine is one of the team's own printers don't show on Shop Fab: they're on **3D Printing**, with a page for **Bambu** (the H2D included) and one for **Markforged**. Printed parts use a short list of statuses: **Released**, **Sliced**, **Printing**, **Ready QA**, **In Stock** and **Reproduction**.

> Both the Build Team and the CAD Team work printer parts. ARAN and PCBway print too, but they're outside partners: see [Factory Fab](/tutorials/fab/factory-fab).`,
  steps: [
    {
      title: "Open 3D Printing and pick Bambu or Markforged",
      body: `In the left panel, open **3D Printing** (its arrow lists both with a count). The page has a big box for each: the number is how many parts wait there, and the line under it says how many are released and how many packs are open. Tap one.`,
      video: "print-parts/1",
      shot: "Phone. Left panel → 3D Printing; the page shows Bambu and Markforged boxes; tap Bambu.",
      phone: true,
    },
    {
      title: "Put released parts in a pack",
      body: `A printer's page has **Released** (parts waiting), **Packs** and **In Stock**. Press **＋ Pack**, tap the Released cards you'll print together (one plate, say), keep **New pack** (or pick an open pack to add to) and press **✓ Create pack**.

On Bambu, pick the printer it will print on too (H2D, P2S, A1…). It shows on the pack's picture, where you can change it; a yellow **Printer?** means nobody has yet.

A pack has no name: it shows the day it was made and its parts.`,
      video: "print-parts/2",
      shot: "PC. Bambu page: press ＋ Pack, tap three Released cards, pick P2S, press ✓ Create pack; the pack appears under Packs.",
    },
    {
      title: "Get the print plates",
      body: `**Claude** makes the plates, on a PC with the OrbitBOM folder: open a new Claude Code session there and ask, for example, "make the build for the pack of 1 Jan". It lays out every part still to make, picks each part's side and saves the build on the pack. On Bambu it also puts more infill where the load is and keeps supports out of pulley teeth.

The pack's picture then has a **Claude** button. Tap it to see each plate, what was set for each part and why, and to download the file. On Bambu, open it in Bambu Studio, look at its warnings, slice and print. On Markforged, load each plate into Eiger and set what the parts say. A yellow **Out of date** means the pack changed since: ask for a new build.

Printing something simple yourself? The **download** icon gives each part's own STL file.`,
      video: "print-parts/3",
      shot: "PC. On the new pack card click the download icon; three STL files download one after another.",
    },
    {
      title: "Move the pack along with its big status button",
      body: `Each pack (and each loose card) has one wide coloured status button. Tap it and pick the next status: **Sliced** once it's sliced, **Printing** while it prints, **Ready QA** when it's off the plate. On a pack it sets every part inside.

Then a CAD member goes through its QA checklist, and approving it puts it **In Stock** (only an admin sets In Stock without that check). A pack whose parts are all In Stock moves to the folded **In Stock** section and stays there for 30 days.`,
      video: "print-parts/4",
      shot: "Phone. Tap the pack's big status button, pick Sliced; tap again, pick Printing; then Ready QA.",
      phone: true,
    },
    {
      title: "A print failed? Send it to Reproduction",
      body: `Open the pack, tap the failed part's status button and pick **Reproduction** (a window asks why; the reason goes on the part's note). To print it in a new pack, press **Remove from pack** under it: it shows under **Released** again, ready for the next ＋ Pack.`,
      video: "print-parts/5",
      shot: "PC. Open a pack, tap one part's status button, pick Reproduction; press Remove from pack under it; the part shows under Released.",
    },
  ],
  tips: [
    "Tap a pack to open it and see each part with its own status button. **Delete pack** removes the pack only; its parts keep their status.",
    "While picking for a pack, a long press and drag (or a mouse drag) draws a box over several cards.",
    "A part on a printer for its second process shows here once it gets there.",
  ],
  troubleshoot: [
    {
      problem: "My printed part isn't on 3D Printing",
      fix: "Its machine isn't a team printer. Open the part and set its process to **Bambu** or **3D Print - Markforged**. For the H2D it's **Bambu** too: the pack says which printer.",
    },
    {
      problem: "“Only an admin sets a 3D printed part back to Not Started”",
      fix: "Teams move printer parts from Released on. Ask an admin if a part really needs to go back to Not Started.",
    },
  ],
  related: ["factory-fab", "shop-fab-batches"],
});
