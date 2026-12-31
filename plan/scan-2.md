# Scan 2: measure the part, don't guess what it looks like

Status (2026-12-31): built, after Harel's go ("make sure you build it the best way, check again then build"). It replaces the
recognition in `plan/item-recognition.md` (rounds 1-10). **Not tried on real parts yet**: every number below is from made-up photos.

## Why today's Scan can't be tuned into a good one

1. **It has no sense of size, and our parts differ by size.** A 1/2" and a 3/8" spacer, a 515 and a 520 mm belt, an 8x22 and a
   10x26 bearing give the same picture. Even a perfect eye would put the right item first about a quarter of the time (below).
2. **It compares with pictures we mostly don't have.** 416 of 1,131 items have a picture it could read. Screws: 2 of 144. Bearings: 10 of 61.
3. **It never learned.** It was meant to improve from people's picks. After four days live: 0 looks learned for items, 0 for robot parts.
4. **It was only tested on made-up photos.** The one real clip we have (30T gear, 2026-11-12) shows why that matters: the phone's own shadow
   gets taken for the part.
5. **It decides from a moving camera**, with about ten time limits and thresholds tuned on those made-up photos, and nothing records what it got wrong.
6. **The AI behind it is asked in the wrong order.** Gemini 3 Flash goes first; its free limit is reported as about 20 questions a day,
   Flash-Lite's about 500 (one blog's reading of its own account; ours shows in AI Studio).

## What was measured

**Our own item records**, 641 gears, pulleys, sprockets, belts, bearings, wheels and screws. The kind, shape and tooth count are assumed to be read
perfectly; the sizes get a random error.

| | Right item first | In the first six |
|---|---|---|
| No size (all today's Scan can have) | 24% | 53% |
| Measured within about 0.4 mm | 69% | 98% |
| Measured within about 0.8 mm | 64% | 97% |

What's left is mostly width and hardness, which can't be seen from above: one question settles it.

**Robot parts on a printed mat**, a first test program, 286 real shapes from four systems, 122 made-up photos: tilted, shadowed, noisy, the lens
not known.

| | First | In the first six |
|---|---|---|
| Today's Scan (75 other made-up photos, 228 shapes) | 51% | 79% |
| Measured on the mat | 71% | 93% |

The markers were found in all 122. Not good enough to open a part by itself yet: when it was well ahead it was still wrong in 2 of 54, so it
shows a short list. What it mixes up: tiny parts, near-twins, and belts.

**What this doesn't prove.** These photos are made up too. Measuring depends on geometry, so it should carry over better than looks did, but shiny
aluminium, blue parts on a blue mat and real belts (which don't lie in their CAD shape) are untested.

## The design

One Scan button, one still photo, and three ways to know a part. Each is either sure or says it isn't.

1. **A code** (sticker, barcode): exact and instant. Already works, but only 2 stickers were ever printed. One per drawer and bin comes first.
2. **On the mat**: a printed sheet with markers, one at each PC station and by the drawers. Lay the part on it, hold the phone over it. The markers
   give the camera's place, so the app gets real millimetres at any angle.
   - Robot part: each candidate's 3D shape is drawn as that camera would see it and the outlines and holes are compared.
   - Shop item: outside size, bore, tooth count and belt length are matched with the item's fields. No picture needed.
   - Then one question if two still fit (width, hardness).
3. **No mat**: the AI reads labels and names motors, sensors and tools (Flash-Lite first). A gear gets its tooth count. The answer is always a
   list, never one item opened by itself.

Every scan keeps its photo, what was offered and what was picked, so accuracy is a number from our own shop.

**Goes away**: the look-alike matching for items and robot parts, the background reading of shapes, the kind / bore / wheel guessing and the 24-44 MB
model each phone downloads. **Stays**: codes, the tooth counter, matching by fields (`match.ts`), Take, the web search for new items.

**Cost**: nothing. The measuring runs on the phone, the 3D shapes are already in R2 (no Onshape calls), the AI stays on the free key.

## As built

What changed from the design when it was checked again:

- **The mat is hot pink, not blue.** Blue parts and Orbit blue ones vanished on the blue sheet. Scan reads the colour off the sheet, so any strong
  colour works, and three visible markers are enough.
- **Teeth count on the mat too**, and win over the size: a 47T and a 48T differ by 1 mm.
- The shapes of the robots' parts are still read ahead (their sides in mm, by a CAD member's browser), so only the few that could fit are compared.

56 made-up photos, 286 real shapes, the lens not known: right part first 75%, in the first three 88%, in the first six 93%. When it was 0.02
ahead it was never wrong (12 photos), so only then the first one gets a frame. Weakest: polished metal (first 50%), and red and green parts.

## Next

1. Print the A3 mat in colour at 100%, on matt paper; the line on it must measure 100 mm.
2. Scan 30 real parts on it, picking the right one each time. `/inventory/scan-test` then says how often it was right.
   The aim: the right part in the list for at least 27 of 30.
3. Stickers for the drawers, printed from Settings → Map.
