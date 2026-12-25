---
name: fab-times
description: Estimate how long fabrication takes in the shop - a machine's queue, one batch, one part, or whether work should go to an outside factory - from the parts' real shapes and the times of past batches, and learn from how long it really took. Use when Harel asks "how long will the CNC be busy", "when will this batch be done", "estimate the times", "should we send these to Zivudim", or says how long a batch took.
---

# Estimate fab times

The app times every Shop Fab batch by itself, from the status changes people already make, and shows none of
it on its pages (Harel, 2026-12-24). You are where the estimates come from. Why it is built this way:
`plan/fab-time-estimates.md`.

A good estimate is a **range**, says **what it rests on**, and is honest when the shop hasn't spoken yet. A
confident wrong number is worse than "I need the feed from whoever runs it".

## 1. Read

1. `knowledge/shop.md` (next to this file): what the team said about each machine, and how past estimates did.
2. `npm run cad -- call get_fab_work` for every machine's queue, then with `'{"machine":"CNC"}'` or
   `'{"batch_id":"..."}'` for the parts and past batches. It costs no Onshape calls. In a member's own Claude it is the
   `get_fab_work` tool. No token on this PC: see `.claude/skills/setup-system/SKILL.md`. In a fresh worktree run
   `npm ci` first.

Leave `robot_id` out for "how long is the machine busy": every robot shares it.

## 2. Estimate, by the best source there is

| You have | Do |
|---|---|
| `from_past_batches.hours` | That is the answer. Narrow or shift it only for a reason you can name (below) |
| Fewer than 5 timed batches | Work it out from the cut (section 3), compare with the batches there are, give a wide range |
| A batch with `gcode` | `cutMinutes` is the least it can take. Add setup, tool changes, sheet changes |
| Nothing for this machine | Ask section 4's questions, or say how much waits (metres, pieces) and no hours |

Reasons to move off the past range, each said out loud: a different material or thickness than the timed batches (their
`stock`), much more pocketing (`pocketed_cm3`) or many more holes per metre, unusually small or large batches (setup is
spread over fewer or more parts), parts marked `not_measured`.

`typical_miss_percent` is how far off this method was on its own past batches. Give it when someone plans around the
number.

## 3. From the cut, when the shop hasn't spoken

For a routed plate, per piece, then times the pieces:

- passes = thickness / depth per pass, rounded up
- profile minutes = cut_m x 1000 x passes / feed (mm/min)
- pocket minutes = pocketed_cm3 x 1000 / (tool diameter x stepover share x depth per pass x feed)
- a round hole as small as the tool is a plunge or drill, not a contour: count it by the hole and take its
  circumference (3.14 x diameter) off cut_m
- plus, per batch: setting up, clamping and zeroing; tool changes; changing sheets; vacuuming and taking parts off

Laser: cut_m x 1000 / cutting speed for that material and thickness, plus a pierce per opening and loading.
Lathe, mill, bending, countersinking: set-ups x minutes per set-up is most of it. Count set-ups from `shape` (each end
that is worked is one), then minutes per piece x pieces.

Do the sum with a small script or line by line, never in your head, and do it twice: once with the fast values, once
with the slow ones. Those are the two ends of the range. **Batch minutes hold loading and breaks, cutting sums don't**: if
there is any past batch, work out its cut the same way, and scale by real / computed.

## 4. What only a person knows

Ask in one go, only what the answer turns on, and write the answers in `knowledge/shop.md` so nobody is asked twice:
endmill, feed and depth per pass by thickness; laser speeds; minutes to set up and to change a sheet; how many machines of
that kind run at once; hours a day the shop is open. Don't fill these in from general knowledge without saying "a general
figure, not ours".

## 5. Answer

One or two lines first: the hours, for what, and from what. Then only what changes a decision: the parts that take most of
it, what isn't measured, what would make it firmer. For example:

> CNC: 4 to 7 hours of machine time waiting over all robots, most likely about 5 (from 5 timed batches of 6 mm plate).
> 3 parts have no 3D shape and aren't in it.

- Machine hours aren't calendar time: ask or say how many hours a day the machine runs before naming a day.
- "Should it go to a factory?": give the shop's hours, and what is known of the factory's turnaround. People decide.
- Never per person: the times are about machines, not about who ran them.
- 3D prints aren't timed here: the slicer's own time is the right number.

## 6. Learn

- **Someone says how long a batch took**, or that it sat overnight: `set_fab_time` with their minutes, or `learn: false`
  and a note. It previews, then needs its `confirm_token`. Only what a person said or measured: feeding it your own
  estimate would teach the app its own guesses.
- **You gave an estimate for a batch:** add a line to the log in `knowledge/shop.md`. Next time you're here, fill in what it
  really took, and why when it was far off.
- The same miss twice is a rule: write it in `shop.md`, dated, and correct the old line instead of adding an exception.
- `why_not` on a past batch says why it isn't learned from. Many "finished on another day" or "no start" means the shop
  isn't pressing In process: tell Harel, since that, not the maths, is what would make estimates better.
- Commit the notes. No member names in them.
