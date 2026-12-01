import { tutorial } from "@/lib/tutorials/types";

// Sources: src/config/stations.ts (Scouting PC, CAD PC, Build PC; fixed items in Computers & Devices),
// src/components/inventory/DevicesPanel.tsx ("+ Add PC", StationMap with "Reset", StationPano on a
// 360° zone with "Reset view", PcIcon drag, PcMenu: Rename, GPU / CPU / RAM, note, "Delete PC";
// PcRow: "Show on the map", Condition 1–5 slider, spec chips, "+ Note", ✕), InventoryPopup.tsx (a
// station's window: category pill only, Season needs, no pencil), ItemCard.tsx ("N PCs" instead of
// − / +), src/lib/inventory/devices.ts (stationPanorama: a 360° zone inside the station's room;
// pano_x / pano_y), src/app/(app)/inventory/actions.ts (removeDevice, updateDevice).
export default tutorial({
  slug: "pc-stations",
  category: "inventory",
  title: "The team's PCs: Scouting, CAD and Build stations",
  summary:
    "The team's computers live in three PC stations. A station's window shows its room with each PC on it, and lists every PC with its name, condition, GPU, CPU, RAM and a note.",
  who: ["everyone"],
  minutes: 3,
  keywords: [
    "pc",
    "pcs",
    "computer",
    "computers",
    "laptop",
    "pc station",
    "scouting pc",
    "cad pc",
    "build pc",
    "computers and devices",
    "add pc",
    "delete pc",
    "rename pc",
    "gpu",
    "cpu",
    "ram",
    "graphics card",
    "pc condition",
    "where is the computer",
  ],
  open: { href: "/inventory/c/computers-devices", label: "Open Computers & Devices" },
  help: ["window:pc-station"],
  intro: `The team has three **PC stations**: **Scouting PC**, **CAD PC** and **Build PC**. Each is a fixed item in **Computers & Devices** (Shop & Machining Tools), tied to its room in the shop. Its count is how many PCs it has, so its card says *3 PCs* instead of showing − / +.

> Anyone can look. Adding, moving, editing and deleting PCs needs the Build Team or the CAD Team.`,
  steps: [
    {
      title: "Open a station",
      body: `Open **Inventory** → **Shop & Machining Tools** → **Computers & Devices**, or type *CAD PC* in the search box. Tap the station's card.

Its window has no photo and no − / +. Instead it shows the station's room with each PC as an icon, and under it a card for every PC.`,
      video: "pc-stations/1",
      shot: "Phone. Inventory: tap Shop & Machining Tools, then Computers & Devices; tap the Build PC card (“3 PCs”); the window opens on the room with three PC icons and three cards below.",
      phone: true,
    },
    {
      title: "Look around the room",
      body: `Most stations show the floor plan around their room, with the room lit. Drag to move around, pinch (or use the mouse wheel) to zoom, and press **Reset** to go back.

When the room has a 360° photo (the CAD PC's cage), you stand inside it instead and each icon sits on its real computer. Drag to look around, pinch to zoom; **Reset view** turns you back to face the PCs.

An icon's colour is its condition, red (1) to green (5).`,
      video: "pc-stations/2",
      shot: "Phone. In the Build PC window, drag the floor plan, pinch in, tap Reset. Then open the CAD PC: the 360° cage photo with PC icons on the desks; drag to look around; tap Reset view.",
      phone: true,
    },
    {
      title: "Find a PC and see what's in it",
      body: `Tap a PC's icon: a small menu opens with its name, **GPU**, **CPU**, **RAM** and its note. Tap anywhere else to close it.

From the list, tap a card (or the PC icon at its left, **Show on the map**): its icon lights up on the map. In a 360° room the view turns to face it.`,
      video: "pc-stations/3",
      shot: "Phone. In the CAD PC window, tap a card's PC icon at its left; the view turns to that computer and its icon pulses; tap the icon; the menu shows GPU, CPU, RAM and the note.",
      phone: true,
    },
    {
      title: "Fill in a PC's details",
      body: `On a PC's card:

- The pencil beside its name renames it (*Driver station laptop*). Empty it to go back to *PC 1*, *PC 2*…
- Slide **Condition** from 1 (barely works) to 5 (like new). It saves when you let go, and the icon takes its colour.
- Tap **GPU**, **CPU** or **RAM** and type it (*RTX 3060*, *i5-12400*, *16 GB*).
- **+ Note** adds a note (*Fan is loud*); tap the note to change it.

The same fields are in the icon's menu.`,
      video: "pc-stations/4",
      shot: "Phone. On PC 2's card: tap the pencil, type “Scouting laptop”, Enter; slide Condition to 2 (the icon turns orange); tap the GPU chip and type RTX 3060; tap + Note and type “Fan is loud”.",
      phone: true,
    },
    {
      title: "Add, move or remove a PC",
      body: `- **+ Add PC** adds one. On the floor plan it appears in the middle of the room; in a 360° room it waits in a row below the others.
- Drag an icon onto the PC's real place. It saves when you let go.
- To remove one, tap **✕** on its card (or **Delete PC** in its menu) and confirm.

The station's count follows: it's always how many PCs it has.`,
      video: "pc-stations/5",
      shot: "Phone. In the CAD PC window, tap + Add PC; a new icon appears below the others; drag it onto an empty desk in the photo; then tap ✕ on another PC's card and confirm Delete; the count goes down.",
      phone: true,
    },
  ],
  tips: [
    "**Season needs** under the list works like any item's: how many PCs the team wants at that station.",
    "Stations can't be renamed or deleted: only their PCs change.",
    "The 360° photo is the shop map's picture of a zone inside the station's room. Admins set it in **Settings → Map** (see [Set up the shop map](/tutorials/team/settings-map)).",
  ],
  troubleshoot: [
    {
      problem: "I can't drag the icons or there's no + Add PC",
      fix: "Changing PCs needs a team. Pick your team on **Profile**, or ask an admin on **Members**.",
    },
    {
      problem: "“That PC was already deleted.”",
      fix: "Someone else deleted it a moment before you. Nothing more to do: the window reloads with the PCs that are left.",
    },
    {
      problem: "A new PC's icon isn't on any computer",
      fix: "New PCs start in the middle of the room (or in a row in a 360° room). Drag the icon onto the right computer.",
    },
  ],
  related: ["item-window", "shop-map", "browse-inventory"],
});
