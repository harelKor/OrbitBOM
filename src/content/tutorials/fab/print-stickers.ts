import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/stickers/PrintWindow.tsx, ScannedPart.tsx
// (/s/<code>), StickerHost.tsx (who gets one), src/components/bom/PartCard.tsx and
// fab/BatchCard.tsx (Download menus), inventory/InventoryPopup.tsx (printer icon), ScanButton.tsx,
// src/lib/labelPrinters/index.ts (printers and sizes), src/lib/stickers/state.ts (the colours).
export default tutorial({
  slug: "print-stickers",
  category: "fab",
  title: "Print QR stickers and scan them",
  summary:
    "Stick a QR code on a finished part or its bag. Scan it with any phone and it says whether the part is still the right version, and opens its drawing, status and count.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: ["sticker", "stickers", "label", "labels", "label printer", "print a label", "qr", "qr sticker", "niimbot", "marklife", "p15", "b1", "bluetooth printer", "scan a sticker", "old version", "right version", "which version is this part", "bag label"],
  open: { href: "/robots/{robot}/fab", label: "Open Shop Fab" },
  help: ["/s/*", "window:stickers"],
  intro: `Two parts of different versions can look the same on the table. A sticker keeps them apart: it has the part's name, the version it was made to, how many, and a QR code.

> The label printers are the **NIIMBOT B1** and the **Marklife P15**. They print from Chrome or Edge on a computer and from Chrome on Android. An iPhone can't reach them, but it scans stickers like any phone.`,
  steps: [
    {
      title: "Open the sticker",
      body: `- **A part**: open the **Download** menu on its card or in its window and press **Sticker**.
- **A whole batch**: open the batch's **Download** menu in Shop Fab and press **Stickers**.
- **An inventory item**: open its window and press the printer icon at the right of its name.
- **A drawer, shelf or zone**: in **Settings → Map**, pick it and press **Print QR code**.

Only made parts that were released have one: before that, nothing says which version the shop makes.`,
    },
    {
      title: "Print it",
      body: `Pick the printer and the size of the label in it, then how many: **One for the bag**, or **One on each piece**. Press **QR code** under the picture to leave the code off and get bigger letters; that sticker can't be scanned. The app remembers the printer, the size and the QR code choice.

Turn the printer on and press **Connect and print**. The browser lists the printers nearby: pick yours. It asks once, until you reload the page.`,
    },
    {
      title: "Scan it",
      body: `Point a phone's camera at the code, or press **Scan** in [Inventory](/inventory). The band at the top says what to do:

- **Green, Right version**: use it.
- **Yellow, Right shape, but check**: the shape is the same, but something else changed. The lines under it say what.
- **Red, Old version: don't use**: the CAD changed its shape after this one was made.
- **Red, Not used any more**: the part was taken out of the robot.
- **Red, Failed QA: don't use**, or **Yellow, Some failed QA**: under it are how many failed, why, and the checker's photo.
- **Grey, Can't tell**: ask the CAD Team.

Below it are the part's status, how many were made, its drawing and **Open part**, with the next step as a big button: **I'm on it** on a part nobody has yet, also one QA sent back, then **+1 made**. An item's sticker opens the item, and a drawer's shows everything kept in it.`,
    },
  ],
  tips: [
    "The code stays the same when you print a part's sticker again. A new release makes a new code, and the old sticker then says so when it's scanned.",
    "**Changed since it was released** in the window means the shop's version is behind the CAD. Making the new one? Press **Update in Shop Fab** first, so the sticker says the new version.",
    "The check is against the last BOM update. A change in Onshape that nobody brought in with **Update BOM** isn't known yet.",
  ],
  troubleshoot: [
    {
      problem: "The printer isn't in the browser's list",
      fix: "Check that it's on and that no phone is connected to it (close the printer's own app). Turn on Bluetooth on the computer, then press **Connect and print** again.",
    },
    {
      problem: "The print is cut or sits off the label",
      fix: "The label size picked isn't the one in the printer. Pick the right one under **Label size**.",
    },
    {
      problem: "There's no Sticker in the Download menu",
      fix: "The part is bought, or wasn't released yet. Release it first: see [Make batches in Shop Fab](/tutorials/fab/shop-fab-batches).",
    },
  ],
  related: ["shop-fab-batches", "count-parts-made", "scan-item"],
});
