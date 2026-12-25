# Time estimates that learn (2026-12-24)

Status: **built on branch `claude/fab-time-estimates-b77a97`, deployed 2026-12-25.** From section 5.4.

Harel, 2026-12-24: nothing new on the app's pages. The app times batches silently, and Claude does the estimating with
tools and a skill of its own. The first plan's hours on To Fab and time line in a batch card are dropped.

## In short

- A batch's clock starts when it goes In process and stops when its last part is made. Nobody types anything, and no page
  shows it.
- Claude reads the queue, each part's cutting work and the timed batches with `get_fab_work`, and estimates with the
  `fab-times` skill. The app's own range comes with it once 5 good batches were timed on a machine.
- Someone says how long a batch really took: `set_fab_time`.
- Last season can't seed it: the app started on 18 October 2026.

## Start and finish

| | When | Why |
|---|---|---|
| **Start** | The first part of a batch goes In process at the batch's machine, with no piece made yet | "I'm on it" (Next up), the batch's status menu, a drag to In process and Claude's tools all do this |
| **Not a start** | Uploading G-code | It moves the batch into the In process section, but nobody is cutting yet |
| **Not a start** | Counting the first piece on a batch nobody started | That piece's own time is unknown, so the batch isn't timed |
| **Finish** | The change that makes the batch's last part made at that machine: counted in full, Post Processing or Ready for QA | The machine is free, even if deburring is left |

A batch that has G-code already sits under In process, so dragging it there does nothing: only its status menu starts it,
until Next up's "I'm on it" lands. A part taken out of a batch isn't a finish: a batch whose last unmade part leaves it
stays "not finished".

### Keeping bad times out

Judged when the times are read, so a rule changed later also applies to old batches. A batch left out comes with its reason.

1. **The next batch started on the same machine first:** the time stops there. This catches "finished, but ticked later".
   Only for the CNC and laser, assumed to be one of each (question 1); two people can use a lathe or a mill.
2. **Finished on another day than it started:** left out. The day turns at 05:00, so work past midnight is fine. This
   covers batches left overnight. Long batches are left out more often, but the maths uses minutes per metre, not minutes
   per batch, so that skews it little.
3. **Under 2 minutes:** left out. Start and finish were ticked together afterwards.
4. **More than 3 times slower or faster than the machine's middle value:** left out of the maths. This catches a finish
   forgotten for hours on the same day.
5. **Started before kickoff:** left out as test data (one date in `src/config/fabTimes.ts`), unless a member gave its
   minutes.
6. **A member's own minutes** (`set_fab_time`) win over the clock; they can also leave a batch out.

Undoing a start removes the clock. A part un-made on the same day lets the clock run on. A part QA sends back on a later
day changes nothing: remakes aren't timed.

## The maths

**Work** is what a batch holds: metres of cut × thickness for plates, pieces for everything else. A metre through 6 mm
counts as two metres through 3 mm.

1. For each timed batch: minutes ÷ work.
2. Take the machine's last 20, drop those more than 3 times off the middle one.
3. Fewer than 5 left: show no hours.
4. The range is the lowest to the highest. From 10 batches on, drop the lowest and highest tenth.
5. Hours waiting = that range × the work not made yet. Claude gets the lowest, middle and highest.
6. Each batch is also predicted from the others: `typical_miss_percent` says how far off that was.

With 5 batches, the next one falls inside lowest-to-highest about 2 times in 3; with 3 it would be a coin toss, hence 5.
A long queue mixes fast and slow batches, so for it the range is wider than needed, which is the safe side.

### Worked example (invented numbers, all 6 mm plate)

| Batch | Cut | Time | Minutes per metre |
|---|---|---|---|
| 1 | 14 m | 70 min | 5.0 |
| 2 | 16 m | 95 min | 5.9 |
| 3 | 12 m | 48 min | 4.0 |
| 4 | 20 m | 130 min | 6.5 |
| 5 | 15 m | 66 min | 4.4 |

62 m wait. Lowest 4.0 × 62 = 4.1 h, middle 5.0 × 62 = 5.2 h, highest 6.5 × 62 = 6.7 h. So **4 to 7 h**.

Batch 6 is 14 m, started at 10:00, and its finish is remembered at 20:00: 43 minutes per metre. The middle is 5.5, so 43
is far past 3 times and is dropped. Still **4 to 7 h**. A plain average would have jumped to 12 h.

## What the app knows per machine

| Work | Known | Used | Not known |
|---|---|---|---|
| **Plates, CNC and laser** | Outline, holes, thickness and amount, from the saved 3D model with no Onshape calls | Cut length × thickness | The endmill used, feed, passes. Pocketed volume is given apart, not in the cut length |
| **Tubes** (laser, CNC) | Section, wall, length | Pieces | Cut length of the holes in the walls |
| **Lathe** | Diameter, length, whether it has steps | Pieces | Number of set-ups, which is most of the time |
| **Manual mill, bending, countersunk** | Amount | Pieces | Number of holes or bends |
| **Prints** | Volume and material, so grams | Not here | Hours. "Finished" only says when someone came back to the printer |

- Claude also gets each part's holes, pocketed volume, size, shape and material, and a batch's **G-code** read for its
  cutting time (moves ÷ feed, `src/lib/fab/gcodeTime.ts`). That is a floor: no acceleration or loading. **Not tried on one
  of the team's real files yet.**
- **Endmill:** a drawing says the biggest one that fits, not the one used, and only parts with a drawing have it. So it
  stays out. A batch cut with a small endmill makes the range wider.
- Plates and pieces on one machine learn apart. A Shop Fab batch is one stock, so a batch is one or the other.
- Parts with no saved 3D shape are listed as `not measured`, never guessed.
- The measure is of the part's current shape, which can differ slightly from the one released.

## Last season's times

There are none in the app. The first commit is from 18 October 2026, `part_history` was created that day, every row is
stamped when it is written, and `plan/architecture.md` left importing the old FRCBOM out. So all of it is from before
this season, which is the test data to leave out. **The learning starts from zero.**

I haven't read production.

## How it is built

**The one hook:** `applyEachPartChanges` in `src/lib/parts/apply.ts`. Every status change and count goes through it: card,
batch menu, drag, "I'm on it", G-code upload, Claude's tools and undo. It writes the time in the same transaction, so
a status and its time save or fail together, and whoever may change the status is already checked. It locks the batch before
its parts, the order Next up's `startFabBatch` uses, so two phones ticking the last two parts at once give one finish. QA and moving
parts between batches lock in that order too.

| Piece | Where |
|---|---|
| Table `fab_times`, migration 0134 | `src/db/schema.ts`; one row per batch, kept when the batch is deleted; in the backup and restore lists |
| When a batch starts and finishes (pure) | `src/lib/fab/batchRun.ts`; written by `batchTimes.ts` |
| A plate's cutting work | `src/lib/fab/cut.ts`, kept in `parts.geometry.cut` by `measureParts` (`SIZED_VERSION` 10: every part is measured again once, from the saved 3D files) |
| Bad times and the range (pure) | `src/lib/fab/estimate.ts`, limits in `src/config/fabTimes.ts` |
| Claude's tools | `src/lib/mcp/toolsets/fab.ts`: `get_fab_work`, `set_fab_time`; data in `src/lib/data/fabWork.ts` |
| The skill | `.claude/skills/fab-times/`; `knowledge/shop.md` grows with what the team says and how estimates did |

Everything stays on our own server: no Onshape calls, no new service, no cost.

## Left out

- **Anything on the pages** (Harel, 2026-12-24).
- **Hours for prints.** The slicer's own time is the honest source: idea 5.13.
- **Times per person.** Not kept: the numbers are about machines.

## Questions for Harel

1. **Is there more than one CNC or laser?** I assumed one of each.
2. **The CNC's usual feed and depth per pass**, from whoever runs it. Until 5 batches were timed, Claude can only estimate
   hours with them.
