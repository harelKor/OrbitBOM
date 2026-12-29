import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/scan/Scanner.tsx (the camera, what it says live, "Hold it flat to the camera",
// Capture, "Getting the scanner ready, N%", camera error), src/lib/recognize/reading.ts (when it opens),
// scan/ScanAnswer.tsx (chips, the question, "Not in the inventory", Add), src/components/scan/ (the button beside the
// search, the robots' list, "Longest side, mm"), scan/shelfLooks.ts (learns from Take and Add),
// scan/ScanResults.tsx ("What it is", "Open with these specs →", "On the shelf", "Search results", "↺ Scan again"),
// src/app/api/inventory/recognize/route.ts ("That's enough scans for today"), src/lib/recognize/lens.ts ("The
// photo search is used up for today."), src/config/apiLimits.ts, scan/ScanTest.tsx (/inventory/scan-test).
export default tutorial({
  slug: "scan-item",
  category: "inventory",
  title: "Scan a part with the camera",
  summary:
    "Hold a part to the camera: Scan works out what it is, counts its teeth, and opens the item or the robot part it is. If we don't have it, it says so and helps you add it.",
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
    "wheel",
    "robot part",
    "which part is this",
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
      body: `Tap the scan button beside the search at the top of any page: it finds the robots' parts and the inventory's items. So does **Scan** in **Inventory**; the one you get when you pick items to lend finds items only. The first time, allow the camera.

The first time on each device it also says **Getting the scanner ready**: it downloads once (about 75 MB), so do it on Wi-Fi. You can already scan codes and gears meanwhile.`,
      video: "scan-item/1",
      shot: "Phone. Inventory: tap Scan beside the search box; the camera view opens in the Scan window.",
      phone: true,
    },
    {
      title: "Hold it on a part, then Take",
      body: `Point at one part, anywhere in the picture. Several things in view? Tap the one you mean, as you'd focus a camera. Blue light scans over it and what Scan reads shows above it, for example **44T Gear**. Then a window opens with what it is and our items that fit, with or without a picture.

- **More than one fits?** It asks the one thing that tells them apart, like the bore or the diameter: tap the answer, or tap **Take** on the right item.
- **It read something wrong?** Tap the × on it, and pick the right one.
- **Not in the inventory** means none of our items is that part. **+ Add it to the inventory** opens the add form with what it read.

**Take** asks how many and what for (a system of the robot you're on, a team, or **+ Else**). If the system's BOM already has some, it asks whether you took those or more on top; **Undo** on the message takes it back. Took only some of what the system needs? Its part shows *4/8 taken* and turns In Stock with the last ones; if they went back on the shelf, tap that tag. Each Take teaches Scan what that part looks like in your shop, so it gets better at it for everyone.

One of our QR stickers works too: an item's opens that item, a drawer's shows everything kept in it.`,
      phone: true,
    },
    {
      title: "A gear, pulley or sprocket: hold it flat",
      body: `Scan counts the teeth, so the whole part has to be in the picture. If it says **Hold it flat to the camera**, turn its round face to the camera. Fingers over a few teeth are fine.

If it can't count them, it asks **How many teeth?**: tap the number.`,
      video: "scan-item/3",
      shot: "Phone. Point at a 44-tooth gear on a plain table; “44T Gear” shows above it; the window opens with the 44T items; tap a bore; tap Take.",
      phone: true,
    },
    {
      title: "A part of the robot",
      body: `Scan compares the part with the 3D shapes of the robots' parts, and shows each one's picture, name, system, status and where it's kept. Tap it to open its window.

- It looks through every robot, the ones under **Old** too. Pick the robot the part is from and only its parts stay. On a robot's page that one is picked already.
- Many plates look alike. Measure the part and type its **Longest side, mm**: only parts of that size stay.
- Tapping the right part teaches Scan that look.

If it says that parts **can't be found yet**, a CAD member has to leave that robot's 3D view open on a computer for a while: it reads the shapes by itself.`,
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
      title: "Not on the shelf: press Capture",
      body: `To find where to buy a part, frame it well and press **📷 Capture**, or press **None of these** in the window. The photo freezes and the answers fill in as they arrive:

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
    "Counting teeth and recognizing parts run on your device, so they don't use any of the team's daily scans. Only a part it isn't sure of spends an AI answer, up to five until **Scan again**. **Capture** spends one AI answer and one photo search.",
    "*/inventory/scan-test* (not linked anywhere) shows the raw answers and what the counter saw, for checking Scan on real parts.",
  ],
  troubleshoot: [
    {
      problem: "“Couldn't open the camera. Allow camera access for this site, or type the name.”",
      fix: "The browser was refused the camera. In the browser's site settings (the lock icon beside the address), allow the camera, then open Scan again.",
    },
    {
      problem: "“That's enough scans for today. Type it instead.”",
      fix: "The team used today's AI answers (they're free but capped). Type the name in the box, or keep scanning: the teeth count and our own parts still work.",
    },
    {
      problem: "“The photo search is used up for today.”",
      fix: "Today's web photo searches are spent. **What it is** and **On the shelf** still work.",
    },
    {
      problem: "The teeth are counted wrong, or not at all",
      fix: "Hold its round face flat to the camera, all of it in the picture, in good light. In the window, tap the × on the count and pick the right number.",
    },
    {
      problem: "“Not sure. Tap the part or move closer”",
      fix: "Tap the part on the screen. Fill more of the picture with it, on a plain background, and turn any printed number to the camera.",
    },
    {
      problem: "There's no Scan button",
      fix: "It's beside the search at the top of the page, and in Inventory beside the search box. A computer needs a camera for it.",
    },
  ],
  related: ["add-item", "browse-inventory", "change-stock"],
});
