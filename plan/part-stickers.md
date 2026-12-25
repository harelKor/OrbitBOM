# Part stickers with a QR code (plan, 2026-12-24)

**Status: built (Harel's go, 2026-12-24), deployed 2026-12-25. Not printed on a real printer yet: Harel tries `/dev/label-printer` on the
B1 and the P15 and scans the stickers.** The code wins where this plan differs.
Harel, 2026-12-25: no A4 sheet and no shop computer list (`/stickers`); a sticker is printed when it's needed.
Harel, 2026-12-24: the team has a Marklife P15 and a NIIMBOT B1; the sticker button goes in the Download menu; inventory items
get stickers too, from their window's name line.
Idea 5.2. Wanted by release, about 23 January 2027.

## 1. What people see

- **Print a part's sticker:** a **Sticker** line in the Download menu (the download icon), on the part's card and in its window.
  A batch's Download menu gets **Stickers** for all its parts. Any team member can print (`work`). Made parts only, once released;
  a released part with nothing else to download still gets the menu.
- **Print an item's sticker:** a printer icon at the right end of the name line in an inventory item's window.
- Both open the same small window: the sticker as it will print, the printer (it remembers the last one), how many (1 by default,
  for the bag; "one each" gives x4 = 4) and Print.
- **Scan:** a normal phone camera, or Inventory's Scan button, opens `/s/<code>`. An item's sticker opens the item's window.
  A part's sticker opens a page with, at the top, full width:
  - green **Right version**, or
  - red **Old version: don't use**, with "Made to V70, the part is now V72" and what changed.

  Under it: picture, name, status, how many are made, QA, the drawing, the system and robot it goes in, the drawer
  it waits in (when one is set on the map), and Open part.
- Signed out: sign in once, then the same page opens (`/login?next=` does this today).

## 2. The sticker

**On the B1**, 50 × 30 mm, printed at 203 dpi (8 dots per mm, 384 × 240 dots):

```
+--------------------------------------------------+
|  1690-27-311-01A            (full width, 5 mm)   |
|  [ QR       ]   V70                    x4        |
|  [ 14.5 mm  ]   Left plate                       |
|  [          ]   Intake, Robot A                  |
+--------------------------------------------------+
```

- **The QR holds** `https://orbitparts.duckdns.org/s/K7M2QX9D`: 41 characters, 29 × 29 squares, medium error correction,
  4 dots a square = 14.5 mm (18.5 mm with its white border). 40 × 30 and 40 × 20 mm labels also fit it.
- **Checked on the computer only:** I drew the codes at printer resolution, blurred and turned them like a camera picture,
  and read them with zxing, the reader Scan falls back to.

  | What the QR holds | Size at 4 dots | Read | Size at 3 dots | Read |
  |---|---|---|---|---|
  | **Short code (chosen)** | 14.5 mm | 12 of 12 | 10.9 mm | 10 of 12 |
  | Part's full id | 18.5 mm | 12 of 12 | 13.9 mm | 10 of 12 |
  | Today's link to a part | 26.5 mm | 11 of 12 | 19.9 mm | 9 of 12 |

- **On the P15**, the small sticker, for small parts: its print head is 12 mm high (96 dots), so the code is the 3-dot one,
  10.9 mm, with the name, version and quantity beside it. On 15 mm wide labels the code keeps its full white border. On 12 mm
  labels it doesn't. In the simulation it read 10 of 12: both misses were with the camera far away, so hold the phone close.
- **An item's sticker:** the name, its size or main spec, and the category. Not the amount or the place, which change; the scan shows both.
- If the site's address ever changes, a phone camera can't open old stickers. The Scan button still can: it reads only the code.
- Thermal labels can fade with heat, oil and solvent, so stick them on after deburring and cleaning.

## 3. What "version" means, and when it's old

The sticker remembers the state the part was **released** at (`parts.released_snapshot`, what the shop made): name,
quantity, material, version label and the shape fingerprint (`shapeSig`). It keeps its own copy, because
"Update in Shop Fab" moves the part's released state and the pieces already cut don't change with it.

The fingerprint is what Shop Fab's Changed warning compares (`fabChanged`). I would split that function so both use
the same shape check:

| Since the sticker was printed | The page says |
|---|---|
| Shape changed | Red: **Old version: don't use** |
| Part removed from CAD, dismissed or deleted | Red: **Not used any more** |
| Only quantity, name, letter or material changed, or the drawing changed after release | Amber: right shape, and what changed |
| Newer version, same shape | Green |
| No fingerprint (a part added by hand) | Grey: "Can't tell, ask CAD" |

- Quantity turns Shop Fab's warning red but not the sticker: a good part stays good when we need two more.
- A spare is compared with the part it is a spare of, since the spare's own copy never updates.
- **Limits:** the app knows the CAD as of the last Update BOM, so the page shows that version and its date. The
  fingerprint is volume, area and inertia, so it doesn't see a mirrored part or a tolerance written only on the drawing.
- Printing when the part has changed since release asks first: print for what was made, or Update in Shop Fab.
- A saved offline copy could say "Right version" wrongly, so `/s/` is never kept for offline.

## 4. Printing

**Works:** Chrome or Edge on Windows and Mac, and Chrome on Android, over Web Bluetooth. The site's security headers allow it: Bluetooth
isn't in our Permissions-Policy, and the browser's default is our own pages only. Each time the page opens, one tap picks the printer.
**Doesn't work:** iPhone, in Safari or Chrome.

**Both printers the team has should work.** They use different commands, so each gets its own driver behind one Print button. Nothing to buy.

| Printer | Use | Driver | How sure |
|---|---|---|---|
| **NIIMBOT B1** | **Main one.** Labels 20 to 50 mm wide, 48 mm print width | `@mmote/niimbluelib` (MIT, updated this week), 31 KB zipped with its 4 small packages | Has its own B1 print sequence and a test for it. I read its Bluetooth and B1 print code and searched the rest: nothing in it calls the internet |
| **Marklife P15** | Small parts | Our own, about 150 lines, from `thermal-label/marklife` (MIT, credited in the file) | They list the P15 as verified over Bluetooth on a real one. Its head width is assumed from the P12 |

- For the P15 I'd write the driver because its commands are few; their package brings 7 packages and 29 KB for 28 printers.
- **B1 Pro** is a different printer (300 dpi). The test page shows which model answered.
- Not used: `marklife-label-printer-web-kit` (closed licence, needs written consent), `toolicious/labler` (GPL-3.0, not opened).
- Drivers load only when someone prints. The QR is drawn with `@zxing/library`, already in the app.

**iPhones and everyone without a printer beside them:**
1. **Send to the shop computer:** the sticker waits in a list. `/stickers`, open on a shop computer or Android phone connected
   to the printer, prints what arrives.
2. **A4 sheet:** a PDF for ready-cut sheets of 24 (70 × 37 mm), with "start at sticker 5" for a used sheet. Works with
   any printer, and is the way to go if both small ones fail.

## 5. Files

- **New:** `src/lib/stickers/` (`state.ts` old or not, `layout.ts` the stickers, `code.ts`), `src/lib/labelPrinters/` (`b1.ts`, `p15.ts`,
  one shared shape), `src/components/stickers/`, `src/app/(app)/s/[code]/`, `src/app/(app)/stickers/`, `src/app/dev/label-printer/`.
- **Changed:** `versions/release.ts` (split `fabChanged`), `DownloadMenu` in `PartCard.tsx` (and where the card and `PartDetails.tsx` decide
  to show it), `BatchCard.tsx`, `InventoryPopup.tsx` (the window's `actions`), `ScanButton.tsx` (our own code opens the part or item;
  every other code works as before), `public/sw.js`, `storage/backup.ts`, `config/hebrew.ts`, a tutorial with its Hebrew copy, `package.json`.
- **One migration, one table** (next free number when building): `stickers` = code, the part or the item, a part's released state it was
  made to, who printed it and when, copies printed, copies waiting for the shop computer. Printing the same state again uses the same
  code; an item keeps one code for good. Deleting a part or item keeps its sticker's row, so the scan can say so.

## 6. Order of work

1. **Test page** `/dev/label-printer`, for both printers: connect, which model answered, battery, a border, a sample sticker, two in a
   row (do they stay lined up?). It runs on Harel's PC at `localhost` in Chrome or Edge, since `/dev` pages are closed on the live
   site. No database, no migration. **About 20 minutes of my work.**
2. **Harel tries it on the real B1 and P15** and scans the stickers with an iPhone, an Android and Inventory's Scan.
   Until then, printing isn't verified.
3. Table, scan page, print window, the Download menu line, the item window's icon, Scan button, both printers. **About an hour of my work.**
4. A4 sheet and the shop computer list, for iPhones.

Left out for now: engraved numbers (5.8), battery stickers, a list of old stickers still around.

## 7. Questions for Harel

1. Which label rolls are there: 50 × 30 mm for the B1, and 12 or 15 mm wide for the P15? The layout follows the size.
