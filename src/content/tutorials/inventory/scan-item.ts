import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/ScanButton.tsx (Scan shows on phones while the add box is
// focused; barcode → the box; live lock "36T · hex bore" + "Use →"; "📷 Capture"; camera error),
// scan/ScanResults.tsx ("What it is", "Open with these specs →", "On the shelf", "Search results",
// "↺ Scan again"), src/app/api/inventory/recognize/route.ts (300 a day, "That's enough scans for
// today"), src/lib/recognize/lens.ts ("The photo search is used up for today."),
// src/config/apiLimits.ts, scan/ScanTest.tsx (/inventory/scan-test).
export default tutorial({
  slug: "scan-item",
  category: "inventory",
  title: "Scan a part with your phone",
  summary:
    "Point the phone's camera at a part: it reads barcodes, counts a gear's teeth live, and with one photo tells you what the part probably is, whether the shelf already has it, and where to buy it.",
  who: ["build", "cad"],
  minutes: 3,
  keywords: [
    "scan",
    "scanner",
    "barcode",
    "qr code",
    "sku",
    "camera",
    "photo of a part",
    "what is this part",
    "identify part",
    "recognize",
    "count teeth",
    "teeth counter",
    "gear teeth",
    "sprocket",
    "pulley",
    "green lock",
    "ai",
    "google lens",
    "capture",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["window:scan", "/inventory/scan-test"],
  intro: `**Scan** is for phones in the shop, when you're holding a part and don't know its name. It never adds anything by itself: it shows what it found, and you choose.

> Reading barcodes works for everyone. Capture and adding need the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Open Scan",
      body: `On your phone, open **Inventory** and tap the search box. A **Scan** button appears beside it; tap it. The first time, allow the camera.

Scan only shows on phones, and only while the box is tapped.`,
      video: "scan-item/1",
      shot: "Phone. Inventory: tap the search box; the Scan button appears beside it; tap Scan; the camera view opens in the Scan window.",
      phone: true,
    },
    {
      title: "Barcode or SKU: just point",
      body: `Hold a barcode or a printed SKU in front of the camera. As soon as it's read, the window closes and the code is typed into the search box, so the shelf shows any item that matches it.`,
      video: "scan-item/2",
      shot: "Phone. In the Scan window, point at a box's barcode; the window closes and the code appears in the search box with the matching card under it.",
      phone: true,
    },
    {
      title: "A gear, pulley or sprocket: wait for the green lock",
      body: `Put the gear inside the round aim ring and hold still, flat to the camera. When the counter is sure, a green ring locks onto the gear with its tooth count above it, for example **36T · hex bore**.

Tap **Use →** to take that count straight away. The result opens with those specs and the photo search.`,
      video: "scan-item/3",
      shot: "Phone. Point at a 36-tooth gear on a plain table; the ring closes in and turns green with “36T · hex bore”; tap Use →; the results show.",
      phone: true,
    },
    {
      title: "Anything else: press Capture",
      body: `For any other part, frame it well and press **📷 Capture**. The photo freezes and the answers fill in as they arrive:

- **What it is**: the AI's guess, with its specs. For a toothed part, tap whether it's a gear, pulley or sprocket.
- **On the shelf**: items that look like it. Tap one to open it.
- **Search results**: the same product in stores and on the web (Google Lens).`,
      video: "scan-item/4",
      shot: "Phone. Point at a bearing, tap 📷 Capture; “Reading the part…” then What it is fills in, On the shelf shows one item, Search results list store products.",
      phone: true,
    },
    {
      title: "Add it, or open what's on the shelf",
      body: `- It's on the shelf already: tap it under **On the shelf** and use **+** in its window.
- It's new: tap **Open with these specs →**, or a store under **Search results**. The add form opens filled in, with your photo as its picture (unless you pick a store's). Check it and press **Add to inventory**.

Wrong part in the photo? **↺ Scan again**.`,
      video: "scan-item/5",
      shot: "Phone. In the results, tap Open with these specs →; the Add an item sheet opens with the category, specs and the scan photo; tap Add to inventory.",
      phone: true,
    },
  ],
  tips: [
    "Light matters: a plain background and no shadows help both the teeth counter and the AI.",
    "The live count only needs the camera, so it doesn't use any of the team's daily scans. **Use →** spends one photo search; **Capture** spends one AI answer and one photo search.",
    "*/inventory/scan-test* (not linked anywhere) shows the raw answers and what the counter saw, for checking Scan on real parts.",
  ],
  troubleshoot: [
    {
      problem: "“Couldn't open the camera. Allow camera access for this site, or type the name.”",
      fix: "The browser was refused the camera. In the browser's site settings (the lock icon beside the address), allow the camera, then open Scan again.",
    },
    {
      problem: "“That's enough scans for today. Type it instead.”",
      fix: "The team used today's AI answers (they're free but capped). Type the name in the box, or use the live teeth count, which still works.",
    },
    {
      problem: "“The photo search is used up for today.”",
      fix: "Today's web photo searches are spent. **What it is** and **On the shelf** still work.",
    },
    {
      problem: "The ring never turns green",
      fix: "Hold the gear flat and still, fully inside the ring, on a plain background. Very fine or worn teeth may not lock: press **Capture** instead.",
    },
    {
      problem: "There's no Scan button",
      fix: "Scan shows only on phones, and only while the search box is tapped. Tap the box first.",
    },
  ],
  related: ["add-item", "browse-inventory", "change-stock"],
});
