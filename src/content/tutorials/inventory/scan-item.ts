import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/inventory/scan/Scanner.tsx (the camera, the mat's hints, "Hold it flat to the camera",
// Capture, "Print the mat", camera error), scan/sight.ts (the mat), src/lib/recognize/reading.ts (what fits),
// scan/ScanAnswer.tsx (chips, the question, "Not in the inventory", Add), src/components/scan/ (the button beside the
// search, the robots' list), src/lib/scan/ (measuring), scan/LastScans.tsx,
// scan/ScanResults.tsx ("What it is", "Open with these specs →", "On the shelf", "Search results", "↺ Scan again"),
// src/app/api/inventory/recognize/route.ts ("That's enough scans for today"), src/lib/recognize/lens.ts ("The
// photo search is used up for today."), src/config/apiLimits.ts, scan/ScanTest.tsx (/inventory/scan-test).
export default tutorial({
  slug: "scan-item",
  category: "inventory",
  title: "Scan a part with the camera",
  summary:
    "Lay a part on the printed scan mat and point the camera at it: Scan measures it and shows the item or the robot part it is. If we don't have it, it says so and helps you add it.",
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
    "scan mat",
    "print the mat",
    "measure a part",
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

The scan mat is a pink sheet with black and white markers. No mat in the shop yet? Tap **A4** or **A3** beside **Print the mat** in the Scan window. Print it in colour at 100% ("Actual size"), then check with a ruler that its line is 100 mm long. Lay it flat, or glue it to a board.`,
      video: "scan-item/1",
      shot: "Phone. Inventory: tap Scan beside the search box; the camera view opens in the Scan window.",
      phone: true,
    },
    {
      title: "Lay it on the mat, then Take",
      body: `Put one part on the mat, off the markers, and hold the camera over it so the whole mat is in the picture. Blue light follows the part and its size shows above it. Hold still for a moment: a window opens with our items of that size, with or without a picture.

- **More than one fits?** It asks the one thing that tells them apart, like the bore or the diameter: tap the answer, or tap **Take** on the right item.
- **It read something wrong?** Tap the × on it, and pick the right one.
- **Not in the inventory** means none of our items is that part. **+ Add it to the inventory** opens the add form with what it read.

**Take** asks how many and what for (a system of the robot you're on, a team, or **+ Else**). If the system's BOM already has some, it asks whether you took those or more on top; **Undo** on the message takes it back. Took only some of what the system needs? Its part shows *4/8 taken* and turns In Stock with the last ones; if they went back on the shelf, tap that tag.

One of our QR stickers works too: an item's opens that item, a drawer's shows everything kept in it.`,
      phone: true,
    },
    {
      title: "No mat? Gears, pulleys and sprockets",
      body: `Without the mat Scan counts the teeth, so the whole part has to be in the picture. If it says **Hold it flat to the camera**, turn its round face to the camera. Fingers over a few teeth are fine.

If it can't count them, it asks **How many teeth?**: tap the number.

Any other part without the mat: hold it still and the AI has a look. It knows parts with a printed name or number best.`,
      video: "scan-item/3",
      shot: "Phone. Point at a 44-tooth gear on a plain table; “44T Gear” shows above it; the window opens with the 44T items; tap a bore; tap Take.",
      phone: true,
    },
    {
      title: "A part of the robot",
      body: `This needs the mat. Scan compares the part's outline with the 3D shapes of the robots' parts, and shows each one's picture, name, system, status and where it's kept, the likeliest first. Tap it to open its window.

- It looks through every robot, the ones under **Old** too. Pick the robot the part is from and only its parts stay. On a robot's page that one is picked already.
- Many plates have nearly the same outline, so look through the list before you tap. A blue frame marks one that fits clearly better than the rest.
- Lay a part on its flat side. The right one isn't there? Turn the part over and scan it again.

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
    "Light matters: even light with no glare on the part. Shadows on the mat are fine.",
    "Measuring and counting teeth run on your device, so they don't use any of the team's daily scans. Only a part it isn't sure of spends an AI answer, up to five until **Scan again**. **Capture** spends one AI answer and one photo search.",
    "*/inventory/scan-test* (not linked anywhere) shows the last scans, with what was offered and what was picked, and how often Scan was right.",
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
      problem: "“Turn the part a little, it shines”",
      fix: "Polished metal mirrors the mat. Turn the part, or move it away from the lamp.",
    },
    {
      problem: "“Print the mat in colour”",
      fix: "Scan finds the part by the mat's colour, so a black and white print doesn't work.",
    },
    {
      problem: "The sizes are off",
      fix: "The mat was printed smaller or larger. Measure its line: it has to be 100 mm. Print it again at 100%, without \"Fit to page\".",
    },
    {
      problem: "The teeth are counted wrong, or not at all",
      fix: "Hold its round face flat to the camera, all of it in the picture, in good light. In the window, tap the × on the count and pick the right number.",
    },
    {
      problem: "“Not sure. Put it on the mat”",
      fix: "Lay the part on the scan mat, or turn any printed name or number to the camera.",
    },
    {
      problem: "There's no Scan button",
      fix: "It's beside the search at the top of the page, and in Inventory beside the search box. A computer needs a camera for it.",
    },
  ],
  related: ["add-item", "browse-inventory", "change-stock"],
});
