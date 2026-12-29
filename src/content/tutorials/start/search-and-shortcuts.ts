import { tutorial } from "@/lib/tutorials/types";

// Sources: src/components/shell/TopBar.tsx (search box, Ctrl K, phone search button),
// SearchDropdown.tsx (sections, ↑ ↓ Enter Escape, hold to peek on phones), Shortcuts.tsx (Shift + letter),
// UndoRedo.tsx (Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y), HelpButton.tsx (?), Appearance.tsx (Ctrl / Shift + wheel).
export default tutorial({
  slug: "search-and-shortcuts",
  category: "start",
  title: "Search and keyboard shortcuts",
  summary:
    "Find any part, inventory item, page or tutorial from the search box at the top, and get around faster on a PC with Ctrl K, Shift + a letter and the other keys.",
  who: ["everyone"],
  minutes: 2,
  keywords: [
    "search",
    "find a part",
    "find an item",
    "search box",
    "search bar",
    "keyboard",
    "shortcuts",
    "hotkeys",
    "keys",
    "ctrl k",
    "shift d",
    "shift f",
    "shift r",
    "shift c",
    "shift v",
    "shift i",
    "quick jump",
    "filter parts",
    "keyboard shortcuts",
  ],
  steps: [
    {
      title: "Search everything from the top bar",
      body: `Type at least two letters in the search box at the top. A list drops down with:

- **Pages & features** and **Tutorials** that match;
- **Systems**, and **BOM**: parts from every active robot, by system;
- **Inventory**: items from the whole shelf, by category.

Tap a part or item to open its window over the page you're on, so you don't lose your place. Before you type, the list shows what you opened **Lately** on this device. The × at the right of the box clears it.`,
      video: "search-and-shortcuts/1",
      shot: "PC. On the robot dashboard, click the search box, type “bearing”; the dropdown shows BOM parts and Inventory items; click an inventory item so its window opens over the page; close it, click × in the search box.",
    },
    {
      title: "On a phone",
      body: `On a robot's pages (the dashboard, a system, Shop Fab…) the search box sits under the top bar's buttons. Elsewhere, tap the 🔍 button in the top bar to open it.

The results list scrolls on its own. Hold your finger on a result to see its whole name and picture; lift it to close the preview.`,
      video: "search-and-shortcuts/2",
      shot: "Phone. On Inventory, tap the search button in the top bar, type “m5”; scroll the results; hold on one result to show the preview, lift; tap it so the item window opens.",
      phone: true,
    },
    {
      title: "On a robot's pages, it filters too",
      body: `On the robot dashboard, a system and Shop Fab, the words you type also narrow the page itself to the parts that match. A strip above the parts says so; press **Show all** (or clear the box) to see everything again. Going to another page clears the search.

On the CAD page the search doesn't narrow the 3D view, and on a phone it hides behind the 🔍 button so the 3D view gets the room.`,
      video: "search-and-shortcuts/3",
      shot: "PC. On a system page with many cards, type “plate” in the search box; the cards narrow to plates; clear with ×.",
    },
    {
      title: "Keyboard shortcuts (PC)",
      body: `- \`Ctrl K\`: jump to the search box. Then \`↑\` \`↓\` move through the results, \`Enter\` opens one, \`Esc\` closes the list.
- \`Shift H\`: **Home**. \`Shift D\`: the robot's **Dashboard**. \`Shift F\`: **Shop Fab**. \`Shift A\`: **Assembly**. \`Shift M\`: **CAD**. \`Shift R\`: **AI review**.
- \`Shift C\`: **Orders**. \`Shift V\` or \`Shift I\`: **Inventory**.
- \`?\`: help for this page, with these shortcuts at its bottom.
- \`Ctrl Z\`: undo your last change; \`Ctrl Shift Z\` or \`Ctrl Y\`: redo.
- \`Ctrl\` + mouse wheel over cards: card size. \`Shift\` + wheel: card text size.

Shift + letter and undo don't work while you're typing in a box or while a window is open, so they never steal your typing.`,
      video: "search-and-shortcuts/4",
      shot: "PC. With a caption showing each key: press Ctrl K (the search box focuses), Esc, click an empty spot of the page, then Shift F (Shop Fab opens), Shift V (Inventory), Shift D (the dashboard), then ? (the help window opens), Esc.",
    },
  ],
  tips: [
    "The robot pages that Shift + letter opens are for the robot picked in the projects panel on the right.",
    "The 3D views have their own keys (hide, isolate, measure…): see [Hide, isolate, section and measure parts](/tutorials/cad/cad-hide-section-measure).",
  ],
  troubleshoot: [
    {
      problem: "Shift + a letter does nothing",
      fix: "Click on an empty part of the page first: the key is ignored while you're typing in a box or a window is open. On the CAD page some Shift keys belong to the 3D view.",
    },
    {
      problem: "The search finds the part but not on this page",
      fix: "The dropdown searches every active robot and the whole shelf; the page only shows its own parts. Tap the result to open it wherever it is.",
    },
  ],
  related: ["get-help", "undo-and-recent-actions", "app-tour"],
});
