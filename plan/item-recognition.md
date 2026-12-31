# Scan anything: item recognition from the phone camera

Replaced on 2026-12-31 by `plan/scan-2.md`: the look-alike matching in here is gone. Codes and Capture stayed.

Status (2026-11-11): Phase 0 test page and Phase 1 (Scan on phones) shipped together at Harel's
ask; the teeth counter runs live in Scan too (Phase 2's first part). Accuracy on real parts not yet
checked.

The goal: Inventory's **Scan** button stops being barcode-only. Point the phone at a part (a gear,
a Kraken, a CANcoder, a bearing, a bag of bolts), and when it's done the **Add an item** window
opens already filled in: category, specs, name, store link, price, photo. The member checks it
and taps Save.

## Can it be done?

Yes, but not with one engine. Two different problems hide in "recognise the item":

| Kind of item | What works | What doesn't |
|---|---|---|
| Products with a label or a brand look (motors, motor controllers, sensors, encoders, batteries, glue, tools) | A **vision AI model** reads the label and knows the product ("Kraken X60", "CANcoder", "Loctite 243") | Two versions that look the same with no label (NEO vs NEO 1.1): it has to ask |
| Bearings, bolts with a number on them | The model reads "6802 2RS" → `bearings.ts` sizes | Unmarked bolts: length needs a scale (see Phase 3) |
| Gears, pulleys, sprockets | **Counting teeth with plain image maths on the phone** (no AI): accurate on a plain background, photographed from above | AI models are bad at counting teeth: they guess ("about 40"). Never trust them for this |
| Size in mm/inches (bore, OD, bolt length) | Only with something of known size in the photo (a printed scan mat) | A bare photo has no scale |
| Barcodes / SKUs on vendor bags | The existing zxing reader, unchanged | |

So the engine runs three readers on the same capture and merges them:

1. **Barcode** (on the phone, already there): runs live the whole time. If it finds a code it wins,
   as today.
2. **Teeth counter** (on the phone, new, no library): for round toothed parts.
3. **Vision model** (in the cloud, free tier, through our server): everything else.

## Which AI, and does it stay free?

Paid APIs (Claude, OpenAI) are out: they cost per photo. Free options with image input:

- **Google Gemini API, free tier** (recommended). A key from Google AI Studio with **no billing
  account attached** cannot be charged: past the limit it answers "429 quota", it never bills.
  Flash models read labels and know FRC products well. Catches:
  - The free limits have been cut several times (Dec 2025) and Google no longer publishes exact
    numbers. Reports range from ~20 to ~1,500 requests a day for Flash; the real number shows in
    AI Studio. Even 20 a day covers a shop day of adding items; more needs a check in the spike.
  - On the free tier Google may use the prompts (the photos) to improve its products. Photos of
    robot parts on a bench are fine; the app should say so on the scan screen and never send faces
    on purpose (frame the part, small crop).
- **Cloudflare Workers AI** (fallback): the team already has a Cloudflare account for R2. 10,000
  "neurons" a day free, billed only on the paid Workers plan, which we don't have. Its open vision
  models read labels worse than Gemini. Kept as a second provider behind the same interface, used
  when Gemini is out for the day.

Both are called from **our server**, never from the browser, so the key stays on the VM (like
Onshape's). The photo is shrunk in the browser to ~768 px JPEG (~100 KB) first, so the small VM only
forwards it.

## How it works, step by step

1. Member taps **Scan** (same button, same place, phone width). The camera opens as today.
2. Live: barcode reader runs; if the part looks round and toothed, an outline and a live
   "36 teeth" label show over it.
3. Member taps **Capture** (or the barcode hits first). Screen shows the frozen photo and
   "Reading…" (2–5 s).
4. Browser sends the shrunk photo to `POST /api/inventory/recognize` (a route handler, not a
   server action: slow work must not block saves). The server:
   - checks `requireMember` and the team's daily count (a small `recognitions` row per scan; also
     an accuracy log, see below);
   - asks the model for **JSON only**, giving it *our* category list and each category's field
     choices (from `inventory_categories`), so it answers in our words: `{ categoryId, specs,
     brand, product, partNumber, searchQuery, textSeen, confidence }`;
   - merges the phone's tooth count / barcode into the specs (the phone's count wins over the
     model's);
   - runs `parseQuick` on the text it read to fill any missing fields, the way the add box does;
   - looks for it on **our shelf first** (same matching as the add box search). If we already have
     it, the answer says so;
   - searches the team's stores with `searchQuery` (`searchProducts`, the add box's search) and
     takes the best offer: link, price, product photo.
5. The phone opens:
   - **New item:** the add box's **Add an item** window (`ItemForm` with an `emptyDraft` filled from
     the answer), with the scan photo attached as the item's photo and the store link/price. The
     member fixes anything wrong and taps **Save**. Same save path as today (`saveItem` →
     `createItem`), so history, undo and the list glow all work.
   - **Already on the shelf:** that item's window with "Found: 3 on shelf B2", Quantity focused, so
     adding stock is one tap. (Open question 2.)
   - **Not sure** (low confidence): the top 2–3 guesses as rows to pick from, then the form.
   - **Failed / out of free quota:** the form with whatever the phone found (barcode, teeth) and
     the add box's typing as today. Scanning never blocks adding.

## The teeth counter (on the phone)

Plain maths on the captured frame, in the browser (shop machines stay light, per Hosting rules):

1. Grey scale, threshold against the background (Otsu), keep the biggest blob = the part.
2. Its centre (centroid), then the edge distance from the centre at 720 angles around it → a wavy
   ring profile.
3. The teeth are the repeating wave: count it with a Fourier transform of the profile (the
   strongest frequency = tooth count), checked by counting peaks.
4. The hole in the middle: 6 corners = hex bore, round = round bore (a "max-spline"/"rounded hex"
   later if needed).
5. Report confidence; below it, show the count but leave the field for the member.

Works best with the part flat, from above, on a plain contrasting surface (a sheet of paper on the
bench). Belts and chain: out of scope. ~200–300 lines, unit-tested on saved photos.

**Category and pitch:** the model says gear vs pulley vs sprocket (and reads "HTD", "20DP", "#25"
when etched). Without a scale, pitch comes from what it read or the member picks it (chips, one
tap). With the scan mat (Phase 3) the outer diameter + tooth count gives the pitch on its own.

## Phases

**Phase 0 — spike, about a day, nothing shipped.**
- Harel makes a free AI Studio key (no billing), entered on the VM with `enter-secrets.sh`
  (`GEMINI_API_KEY`).
- `/dev/scan` page: take a photo, see the raw model answer and the teeth counter's answer.
- Test on ~30 real shop parts (5 motors/controllers, 5 sensors, 5 gears/pulleys/sprockets, 5
  bearings, 5 shop supplies, 5 random). Write down hits and misses here, and the real daily limit
  shown in AI Studio.
- **Go/no-go:** if the model gets most labelled products right and the counter gets clean gears
  exactly right, continue; if not, stop here with nothing in the live app.

**Phase 1 — Scan opens a filled form.** The recognize route, the prompt built from our categories,
shelf + store matching, the camera screen with Capture, the filled Add an item window. Barcode keeps
working exactly as now. Daily quota message. Members' MCP gets nothing new (it has no camera).

**Phase 2 — the teeth counter** in the live camera view and merged into the answer.

**Phase 3 — only if wanted:** a printed A4 **scan mat** (four corner marks, a known size) on the
bench gives real millimetres: bore size, OD → pitch, bolt length, bearing sizes without a number.
Plus "already have it → add stock".

**Accuracy log:** each scan keeps what was guessed and what the member saved (no photo, just the
fields), so we can see which categories it gets wrong and fix the prompt. One small table
(next migration 0084, RLS on).

## What it costs

Nothing: Gemini free key with no billing account; Cloudflare Workers AI free allocation; photos
are not stored beyond the item photo the member keeps (already R2, already free); one small table
in Supabase. No new paid resource anywhere.

## Decisions (Harel, 2026-11-11)

1. Gemini free tier: yes.
2. Already on the shelf: open the existing item (to add stock), not a new one.
3. Scan mat: probably later, but nothing may depend on it. Everything must work without a scale.

## Round 2 (Harel, 2026-11-12: "works, slowly; wrong gear options")

- Stores are asked only about a named product, 5 s at most; the photo uploads while the part is
  recognised.
- Gears, pulleys, sprockets: only fields printed on the part; a printed count beats the phone's.
- Teeth counter v2: brightness read along circles through the teeth (needs only centre and size),
  centre nudged to the cleanest repeat, light evened out, FFT; the live count shows only when the
  last frames agree; the captured frame is read at 960 px.
- Whole-web photo search: Gemini's Google Search is not on the free tier (429, checked); Serper's
  Lens works (3 credits a search), used only when Gemini names no product or no store has it,
  for COTS / electrical / tools, at most 30 a day.

## Round 3 (Harel's video, 2026-11-12: "very slow, very inaccurate")

A tan gear on a light grey bench with the phone's shadow: brightness took the shadow for the part
and read "8" on all 65 frames. Now: an aim ring on the camera (only inside it counts), part vs
bench by colour (bench colour taken at the ring's edge), counts under 10 dropped, ~10 live frames
added together before a count shows, the counter in a Web Worker, and the phone's own barcode
reader (BarcodeDetector) instead of zxing where it exists (zxing only every 300 ms). On the
video's frames: 31 on most frames, 29-30 on some, nothing while the gear leaves the ring; the gear
looks like 30T, still to be confirmed on the part.

## Round 4 (Harel, 2026-11-12: the gear is 30T, Scan said 31)

A phone at a slight angle spaces the teeth wider on the near side; with 30 teeth that stretch
pulled the strongest repeat (FFT) to 31 on every frame. Now the FFT only says "a gear, about k
teeth"; the exact count follows the tooth wave's phase once round (circles just inside the tips,
plus the outline), which counts every tooth however unevenly spaced. Frames are combined by vote.
A gear crossing the ring's edge isn't counted (amber ring); the ring is 95% of the frame's width.
On the video: 30 shown on 43 frames, never a wrong count (was 31 / 8).

## Round 5 (Harel, 2026-11-13: slow, inaccurate; search the whole web, show results)

Capture no longer opens anything by itself. Results fill in as they arrive: a "What it is" card
with the AI's specs and an "Open with these specs" button, "On the shelf" items, and "Search
results" (the stores by the AI's product name, then Google Lens on the photo, run on every Capture
beside the AI, 60 a day). Each search result opens the add window with that product. The live
counter runs back to back in the worker and draws a green dotted lock that closes in on the gear
and snaps tight once 3 frames agree, with "30T · hex bore  Use →" riding above it.

## Round 6 (Harel, 2026-12-27: "you just hold the camera")

Scan looks by itself: once the picture is still, one Gemini question with our own items' names as a numbered
list, answered by number, opens the likely items with Take on each. QR codes of items and drawers, and a locked
tooth count, open the same list. Capture stays for parts the shelf doesn't have ("None of these" uses it too).

## Round 7 (Harel, 2026-12-27: no circle, "a futuristic scanner", "recognizes parts instantly")

The ring is gone. The part is found anywhere in the picture (`find.ts`: colours of the rim, edges and the eye's own
patch map) and green light scans over it (`scan/hud.ts`, a WebGL shader plus brackets and a point net; calmer with reduced motion).

Recognition moved from Gemini to the device: DINOv2-small (Apache 2.0) turns the camera's picture into 384 numbers, compared with
every item's pictures. Free, no daily limit, nothing leaves the device but the numbers of a part that was taken. fp16 on WebGPU
(44 MB), int8 on the CPU (24 MB), plus the 29 MB runtime; downloaded once per device. A q4 model was smaller but clearly worse.
Gemini is asked only when the looks can't tell.

Measured on 249 WCP parts, many of them near-identical, with **made-up** shop photos (shop pictures turned, shaded and put on benches;
not real ones): 83 through the whole pipeline: the right part first 59%, among those shown 87%, missing 7%; opened by itself right 19
times, wrong once. After two scans of each part were learned (50 parts): first 88%, in the top three 98%. So Take teaches it
(`item_looks`, source "scan", the newest 12 an item). A look takes 50-70 ms on a laptop's graphics chip, about 1.2 s on a CPU.

Still to check on real parts and phones: the numbers above, and how fast an older phone is.

## Round 8, the plan for BOM parts, built in round 9 (Harel, 2026-12-28: "a general part identifier for BOM as well… the same button beside the global search bar")

**What was measured.** 228 different parts from three real systems' 3D models, 114 of them "photographed" twice by the computer (turned,
tilted, relit, on a bench, a hand over part of them). Simulated photos, so real ones will be worse; the comparison between ways is what counts.
"Among 6" = the right part is in the list the window shows.

| Way | First | Among 3 | Among 6 |
|---|---|---|---|
| As today: one picture of each part | 24% | 46% | 61% |
| 12 views of its 3D model, the photo turned level | 39% | 65% | 82% |
| 24 views | 44% | 68% | 80% |
| 24 views, size known within 15% | 58% | 87% | 94% |
| 24 views, one robot's made parts only (132) | 48% | 86% | 97% |
| the same, size known | 67% | 91% | 98% |

**A bigger model** (DINOv2-base) on half of those parts, 12 views each: first 55% against 47%, among 6 the same 89%; with the size, first 73%
against 68%. It's four times slower and 173 MB to download, not 44. So today's model stays.

So: the views matter most, then knowing which robot, then the size. What stays hard: belts and tubes that differ only in length, spacers, mirrored plates.

**What to build**
1. **Scan beside the search bar**, on every page, PC and phone. The scanner of Inventory, which also knows BOM parts.
2. **Looks from the 3D model.** When a CAD member's browser draws the part pictures (`viewer/pictures.ts`), it reads each new shape from 24
   sides too: numbers only, no Onshape calls, about 9 KB a shape, a new table keyed by the mesh (`thumbnailRev`), so parts of one shape share
   them. Older models once, in the background. A bought part's views go to its inventory item as well.
3. **The photo turned level** before it's read (the outline's long side), both ways up.
4. **The window**: the parts it could be, best first, never one alone unless it's clearly ahead. A made part: picture, name, system, status, where it
   is kept, opens its part window. A bought part: its item, with Take. The robot being looked at first; "All robots" looks wider.
5. **Size**: "Longest side, mm" in the window, to type from a caliper, drops what doesn't fit. Later maybe a printed mat that gives it by itself.
6. **It learns**: choosing the right part teaches that look, as Take does for items.

## Round 9 (Harel, 2026-12-28: "it should count the teeth and give the correct by name suggestion, since not all parts have an image")

**Why a 44T came up as the 54T.** The likest picture opened after a third of a second, before a tooth was counted. A count that matched
no item was dropped and the pictures decided. An item with no picture could never be suggested. And the old counter was weak on a tilted
or hand-held gear. So the 54T, the only one with a picture, won.

**Now**: what it is → which of ours that is, by fields and name → pictures only sort. Something toothed waits for its count, a wheel goes by its
type, one question splits what's left (bore, diameter), and "Not in the inventory" is an answer. Robot parts come from 24 drawn views of
their 3D shape. The same window on every page, beside the search.

**The tooth counter** is our own small network (0.5 M numbers, 2 MB, 16-33 ms a picture on a laptop's processor). It marks the tooth tips and
the gear's face; the maths in `tips.ts` turns those into a count, slant and fingers included. It was trained on made-up pictures from the same
drawing program as the tests below, so those tests flatter it. The shops' product photos are the independent check.

### Measured on made-up photos
| | Before | Now |
|---|---|---|
| Teeth right, one picture (384) | 26% | 92% |
| the same with a hand on the gear (180) | 4% | 91% |
| Sure of its count and right | | 327 of 328 |
| Teeth "counted" on parts that have none (67 robot parts) | 3 | 0 |
| An outline found on an empty bench (120 benches) | 120 | 13, all with other things on them |
| the same with a part on it (120) | 120 | 120 |
| Whole Scan, 26 of our gears: the right item first | 1 | 18 |
| the right item in the list | 4 | 26 |
| first shown has another tooth count | 18 | 0 |
| the 15 of them with no picture: in the first five | 0 | 15 |
| 25 more gears, only after: first / in the list / count asked for | | 18 / 25 / 1 |
| Bore told apart from the others with that count (49) | | 48 |

What keeps the right gear from being first is mostly two of ours that differ only in the bore or the width: the window asks.

BOM parts, 75 made-up photos, 228 shapes: first 51%, in the first six 79%; with the longest side typed 59% / 89%; one robot's 162 shapes 54% / 81%,
with the size 56% / 94%; a smaller robot's 66 shapes 76% / 95%. It was sure by itself on 4 of 75, none wrong; with the right shape not read yet it
was sure of a lookalike on 3 of 75. Otherwise it shows the list, the likeliest first. The fewer shapes a robot has, the easier one of them
stands out, so the lead it needs grows then (`leadOf`). The limits were set on these same photos.

### Measured on real pictures (none from our shop yet)
- Shops' product photos of 95 gears, sprockets and pulleys, seen from a slant: the count right on 64% (gears 42 of 57, sprockets 17 of
  21, pulleys 2 of 17: their flanges hide the teeth), off by one or two on 1, far off on 1; on the rest it asks.
- Teeth "counted" on pictures of things that have none (54 from Wikimedia and about 160 of the shops' other products): none.
- What kind of part, 43 photos from Wikimedia: the right kind first 63%, in the first three 86%. The rough group (toothed, wheel, belt…) was named
  on 29, all right. So only that group, or a kind it's sure of, rules anything out.

**Models compared** for the kind: DINOv2-small, with registers, DINOv2-base (173 MB), SigLIP2-base (186 MB), TinyCLIP. DINOv2-small stays: it's already
on every device, so it costs nothing more. SigLIP2 asked in words did best on the real photos (84% first) but 26% on the made-up ones; it's the one to
try if real scans disappoint. The AI (Gemini) wasn't measured: there's no key on the development computer.

**Still to check on real parts and phones**: all of the above, how fast an older phone is, and the background reading of the robots' shapes (it starts by
itself once a CAD member's computer has a robot's 3D view open).

Learned on the way: the older counter answered while our network was still opening, so a phone's first scan of a plate could say "11T"; it now runs only where
the network can't. DirectML gives every picture the same look on some computers, so the eye checks itself with two unlike pictures (`sees`) and
falls back to the processor. What the camera saw before the part must not count: looks at the empty bench said "fastener", so a gear's count, right five
times over, was passed over and it opened as a robot's plate; and the eye's map was stretched to full strength even with nothing there, so
a bare bench had an outline. Something that only may have teeth waits for the count too. A robot's part counts as learned at once in the
list, but opens by itself on what was learned only after three picks; the part opened last is the one that teaches. Tips that also sit on half as many places mean half the count (a 14T pinion read as 28).

## Round 10 (Harel, 2026-12-28, after trying it live: "the BOM part scanning doesnt work", "for gears and stuff like that it takes long")
**Parts not found**: the robot was in the Old folder, which Scan skipped, so 3 of its 477 shapes were read. Old robots are now read (after the
others, or first when it's their 3D view that is open) and looked through, Inventory's Scan finds robots' parts too, and the list has a robot to
pick. Reading a shape sends its 24 views to the eye 8 at a time. The page asks for the robots in use and the old ones apart, and keeps both for the visit.

**Time**: 44 teeth were counted right after 0.3 s, then the window waited for the eye, for the count to hold and for the lock. Now two agreeing counts open
it. Checked before trusting the count alone: on 384 made-up frames of 128 gears two agreeing frames were right for 94% and never wrong (the
rest: no count yet); on 281 real photos of things without teeth, none was counted as a gear. The counter moved to the processor: there it's ready in 0.4 s instead of
3.4 and leaves the graphics chip to the eye, which now reads the pictures of one moment together (six in 240 ms, against about 120 each).

Sandbox on Harel's PC, from the press to the open window, before / after (after: with the PC heavily loaded by other programs, so rather worse than real):

| | before | after |
| --- | --- | --- |
| Gear, first scan of the visit | 7.5 s | 2.7 s (4.5 at worst) |
| Gear, the next ones | 3.1-3.4 s | 0.9-1.3 s |
| Plate of a robot | 5.3 s | 1.7-2.4 s |
| Wheel | 2.7 s | 1.7-2.4 s |
| No graphics chip: gear, the next ones | 4.0 s | 1.0 s |
| No graphics chip: plate | 5.9 s | 5-8 s, not faster |

Plates open once they lie still, after two looks: one look has the right part first on 48% of the simulated photos, three on 51%, so waiting bought little.
**Tried and left out**: comparing outlines as well (first 48% to 52%, first six 77% to 73-76%, on 75 photos).

**Tap** (Harel: "a focus feature like in camera by tapping on the screen at the object"): the piece under the finger is the part, followed from there; the
lens is focused on it too where the browser allows (Chrome on many Androids, not an iPhone). Not tried on a phone yet.
