import { tutorial } from "@/lib/tutorials/types";

// Sources: src/app/(app)/pit/ (PitScreen.tsx, actions.ts: who may do what), src/components/pit/ (PitView.tsx,
// PitRow.tsx, LineWindow.tsx, PasteWindow.tsx, EventWindow.tsx, PitScan.tsx, PrintSheet.tsx, SpareNote.tsx),
// src/lib/pit/ (stages.ts, view.ts, spares.ts, events.ts), src/config/pitTools.ts, src/components/bom/PartDetails.tsx
// (SpareTag).
export default tutorial({
  slug: "pit-packing",
  category: "assembly",
  title: "Pack for a competition on the Pit page",
  summary: "The Pit page lists the spares and tools that go to a competition. Each line gets three ticks: packed, checked by a second person, and back home.",
  who: ["build", "cad"],
  minutes: 4,
  keywords: [
    "pit",
    "competition",
    "event",
    "pack",
    "packing",
    "packing list",
    "pack list",
    "what to bring",
    "spares",
    "spare parts",
    "tools",
    "toolbox",
    "packed",
    "second check",
    "came back",
    "unpack after the event",
    "print the list",
    "wrong version spare",
    "paste from a sheet",
    "new event",
    "close event",
  ],
  open: { href: "/pit", label: "Open Pit" },
  help: ["/pit", "/pit/*"],
  intro: `Each competition is an **event** with its own two lists: **Spares** and **Tools**. Every line is ticked when it's packed, again when a second person has checked it, and once more when it's back in the shop.

> Everyone can look and print. Ticking, adding and changing lines need the Build Team or the CAD Team. Only admins start, edit, close and delete events.`,
  steps: [
    {
      title: "Open the list",
      body: `In the left panel, under **Robot**, press **Pit**. It opens on the newest open event. To see another one, pick it under the title.

Two rows of buttons choose what you're doing:

- **Spares** or **Tools**: which list. The numbers say how many lines are ticked, like *12/40*.
- **Packed**, **Second check** or **Came back**: which tick you're giving.`,
    },
    {
      title: "Pack, and tick each line",
      body: `Press **Packed**. When a thing is in its box, tap its line: it gets a tick with your name. Everyone sees the same list, and what others tick shows up by itself.

- The lines are in sections; press a section's name to open or close it. On a phone one is open at a time, and when it's all ticked the next one opens.
- **Only what's left** hides the lines already ticked.
- Ticked by mistake? Tap the line again. If someone else ticked it, you're asked first.
- **⋮** at the end of a line opens it. Write which box or drawer it's in under **Packed in**, and add a photo. It also shows who ticked it and when.`,
    },
    {
      title: "Have someone else do the second check",
      body: `Press **Second check** and hand over to someone who didn't pack. They open each box, look at the real thing and tick its line.

The app doesn't stop one person from giving both ticks, so it's up to you that two people look.`,
    },
    {
      title: "Or tick with the camera",
      body: `Press **Scan** and point the camera at one thing after another. It gives the tick you picked on the page, and the window's title says which one.

- An item from the inventory: press the button on the right item, for example **Packed**.
- A part we made: scan its QR sticker, and its line is ticked at once.

The top says how many you ticked and how many are left. Press **Done** to finish. Something without a code is often quicker to tick by hand.`,
    },
    {
      title: "Check that the spares fit",
      body: `Parts of the event's robot that need spares are on the list by themselves. An admin sets how many on the part's window, with **+ Spare** on its **Quantity** line (only on the competition robot, Robot A).

Under each one it says how many are ready, like **2 of 3 ready**, what is still being made, and if the spare fits:

- **Same version as the robot**, green: pack it.
- **Different version**, red: it may not fit. Ask the CAD Team before you pack it.
- **Check by hand**, yellow: the app can't be sure. Hold it against the robot's part.
- **No spare made yet**: nothing to pack so far.

**Broke this season, no spare left**, under the lists, names parts that are worth one more spare.`,
    },
    {
      title: "Add what's missing from the list",
      body: `Open **⋮** at the top of the page:

- **Add a spare** or **Add a tool** (by the list you're on): write its name, section, quantity and box. Pick a name the inventory knows and the line gets its picture.
- **Paste from a sheet**: copy the name and quantity columns from a spreadsheet, paste them, give a **Heading**, and every row becomes a line.

To take a line off, open it and press **Delete**. A spare that comes from the robot's BOM goes away only when the part's spares needed is set to 0.`,
    },
    {
      title: "Print it, and take the paper along",
      body: `**Print** makes both lists on paper, with the box of each line and three tick boxes. What's ticked already is printed ticked. Take it to the competition and check there with a pen.`,
    },
    {
      title: "Back in the shop: Came back",
      body: `Press **Came back**. Now the list shows only what was packed. Tick each thing as it goes back to its place; what stays unticked is what's missing.

Then an admin opens **⋮** and presses **Close event**. It says how many packed lines haven't come back. A closed list can only be read and printed, until an admin presses **Open again**.`,
    },
    {
      title: "Admins: start the next event",
      body: `**⋮** → **New event** (the first time, the **New event** button). Write its name and first day, and pick the **Robot**: its parts that need spares join the list by themselves.

**Start with the list of** copies an earlier event's lines without their ticks and photos, or starts from **The team's tool list** or **An empty list**. Press **Start event**.

**Edit event** changes the name, the day or the robot later. **Delete event** moves the whole list to Recently deleted for 30 days.`,
    },
  ],
  tips: [
    "Packing doesn't change any count in Inventory. If something won't come back, fix its count there too.",
    "On a wide screen each line shows all three ticks, so you can give any of them without switching.",
  ],
  troubleshoot: [
    {
      problem: "“This event is closed. An admin can open it again.”",
      fix: "Closed lists are read only. Ask an admin to open **⋮** and press **Open again**.",
    },
    {
      problem: "The robot's spares aren't on the list",
      fix: "The event is for another robot, or no part needs spares yet. If another robot's parts do, the page says so and an admin can switch to it with one button. Otherwise an admin sets **+ Spare** on the part's **Quantity** line.",
    },
    {
      problem: "“That isn't on this list.”",
      fix: "Scan looks in this event's Spares and Tools. Add the thing with **⋮** and then tick it. Picked from the inventory's names, its line is found by Scan too.",
    },
    {
      problem: "“It wasn't packed.”",
      fix: "You're on **Came back**, which only knows what was ticked **Packed**. If it did go, press **Packed** and tick it there first.",
    },
  ],
  related: ["robot-issues", "scan-item", "print-stickers", "lend-items"],
});
