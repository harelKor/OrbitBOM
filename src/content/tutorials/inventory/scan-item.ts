import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/ScanButton.tsx (Scan shows everywhere; barcode → the box; live lock "36T · hex bore" + "Use →"; "📷 Capture"; "Getting the scanner ready, N%"; camera error),
// scan/hud.ts (the blue scanning), scan/shelfLooks.ts (learns from Take and Add),
// scan/ScanResults.tsx ("What it is", "Open with these specs →", "On the shelf", "Search results",
// "↺ Scan again"), src/app/api/inventory/recognize/route.ts (300 a day, "That's enough scans for
// today"), src/lib/recognize/lens.ts ("The photo search is used up for today."),
// src/config/apiLimits.ts, scan/ScanTest.tsx (/inventory/scan-test).
export default tutorial({
  slug: "scan-item",
  category: "inventory",
  title: "Scan a part with the camera",
  summary:
    "Hold a part or a QR code to the camera: the matching items open by themselves, each with a Take button. If we don't have it, one photo finds where to buy it.",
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
    "blue lock",
    "ai",
    "google lens",
    "capture",
  ],
  open: { href: "/inventory", label: "Open Inventory" },
  help: ["window:scan", "/inventory/scan-test"],
  intro: `**Scan** is for when you're holding a part: on a phone, or on a laptop with its own camera. It opens what it found; you choose what to do with it.

> Reading barcodes works for everyone. Recognizing parts, Take and adding need the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Open Scan",
      body: `Open **Inventory** and tap **Scan** beside the search box. The first time, allow the camera. The same button is there when you pick items to lend.

The first time on each device it also says **Getting the scanner ready**: it downloads once (about 75 MB), so do it on Wi-Fi. You can already scan codes and gears meanwhile.`,
      video: "scan-item/1",
      shot: "Phone. Inventory: tap Scan beside the search box; the camera view opens in the Scan window.",
      phone: true,
    },
    {
      title: "Hold it on a part, then Take",
      body: `Point at one part (a motor, a wheel, a gearbox), anywhere in the picture. Green light scans over it and its likely names show under it; when it's sure, a list opens with the item it is, or a few that look like it. In a hurry? Tap a name.

Press **Take** on the right one: type how many, choose what for (a system of the robot you're on, a team, or **+ Else**), and press **Take**. If the system's BOM already has some, it asks whether you took those or more on top; **Undo** on the message takes it back. **None of these** looks the part up on the web instead. Each Take teaches Scan what that part looks like in your shop, so it gets better at it for everyone.

One of our QR stickers works too: an item's opens that item, a drawer's shows everything kept in it.`,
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
      title: "A gear, pulley or sprocket: wait for the blue lock",
      body: `Hold the gear still, flat to the camera and all of it in the picture. When the counter is sure, a blue frame locks onto the gear with its tooth count above it, for example **36T · hex bore**, and our items with that many teeth open.

Nothing on the shelf has that count? Tap **Use →**: the result opens with those specs and the photo search.`,
      video: "scan-item/3",
      shot: "Phone. Point at a 36-tooth gear on a plain table; a blue frame locks on with “36T · hex bore”; tap Use →; the results show.",
      phone: true,
    },
    {
      title: "Not on the shelf: press Capture",
      body: `For a part we don't have, frame it well and press **📷 Capture**. The photo freezes and the answers fill in as they arrive:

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
    "The live count only needs the camera, so it doesn't use any of the team's daily scans. Recognizing our own parts runs on your device and is free too. Only a part it isn't sure of spends an AI answer, up to five until **Scan again**. **Use →** spends one photo search; **Capture** spends one AI answer and one photo search.",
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
      problem: "A gear never gets its blue frame",
      fix: "Hold the gear flat and still, all of it in the picture, on a plain background. Very fine or worn teeth may not lock: press **Capture** instead.",
    },
    {
      problem: "“Not sure. Move closer or turn it”",
      fix: "Fill more of the picture with the part, on a plain background, and turn any printed number to the camera.",
    },
    {
      problem: "There's no Scan button",
      fix: "Open Inventory: Scan is beside the search box. A computer needs a camera for it.",
    },
  ],
  related: ["add-item", "browse-inventory", "change-stock"],
});
