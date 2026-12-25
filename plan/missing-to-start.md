# What's missing to start (Assembly page), 2026-12-24

**Status: built 2026-12-24 (Harel: "Build it"; a part waiting for QA is not ready).** Rules `src/lib/assembly/ready.ts` and
`stock.ts`, data `loadStock` in `src/lib/data/assembly.ts`, UI `ReadyLine`, `MissingWindow`, `KitList` in
`src/components/assembly/`. Idea 6.1; wanted for
assembly in February 2027. Read at commit `7b87fd4`, from the code only (no live data).

It answers one Slack question: "what's assembled, and what's missing to start wiring tomorrow?"

## 1. What you see on a phone

**At the top of every column** (the robot, a system, a sub-assembly), under its name:

> **Build now:** 1, 2 · Gearbox 3
> **Parts are here, but earlier steps come first:** 6
> **Waiting for parts:** 3, 4 · 5 parts

A tap on a number goes to that step. A system also lists its sub-assemblies' steps, because each can be built on its own bench.

**On each step**, one line under its title:

- green: **Parts ready**
- amber: **Waiting on 3 parts: 2 at the CNC, 1 on order (12 Feb)**
- grey: **Parts ready, after step 3**
- a sub-assembly or system step: **2 of 7 steps can be built now · waiting on 5 parts**

The step's own parts list shows how many are here ("4 of 8") and where the rest are. A finished step shows nothing new.

**A tap on the line opens "What's missing"**: this step's missing parts, then those of the unfinished steps before it, grouped
by where they are (CNC, QA, on order, not released). A tap on a part opens its window. This is the wiring answer: the wiring step
may have no parts of its own, and the window lists what holds up the steps before it.

**Kit list** button on a sub-assembly, a system and a step:

- **Collect**: name, picture, how many, grouped by drawer, each group with the map icon that flies there. Made parts use the
  system's In Stock drawer (Settings → Map), bought parts their item's place (else its group's, else its category's, as Inventory
  shows it). None of those: under "No place set".
- **Already at assembly**: parts sent with Send to assembly.
- **Not here yet**: the missing ones, with where they are.
- Copies already in the robot or in a ticked step are left out.
- Each line has a tick for while you walk. Ticks stay on that phone and aren't shared.

## 2. Rules

### How many copies are here

| Part | Copies that are here |
|---|---|
| Made, In Stock | The quantity it was released at, up to the CAD quantity. CAD went from 4 to 6 after release: 4 are here, 2 are "not released" |
| Made, any other status | 0. "5 of 8 made" is shown but doesn't count, since QA passes the part as a whole |
| Ready for QA | 0, shown as "at QA" (**question 1**; `isDone` counts it as done, so this rule can't use `isDone` alone) |
| Bought, linked to an item | What the shelf covers for this robot (`computeUsage`, the same split between robots as everywhere). Never less than its In Robot count |
| Bought, not linked, or a sheet item | All of them when In Stock, else the card's own stock count |

Status is always `computeStatus`; the machine is `statusMachine`. Spare copies and parts removed from CAD are left out.

### What a step needs

- Only the parts it adds. Earlier steps it brings in whole cost nothing again.
- A step with single copies needs that many. A step with the whole part needs all copies except the single ones other steps name.
- The same copies in two steps count once, in the earlier step. The later one only shows them again.
- A part that left the BOM: the step says "1 of its parts left CAD" and is never called ready.

### Two steps that want the same few parts

1. Ticked steps take theirs first, then the other In Robot copies are used up.
2. The rest go out in build order: down the robot's column, into each system and sub-assembly where its step stands. Systems with
   no step in the robot's column come last, by name.
3. Bought parts linked to one item are one pile for the whole robot. Another robot's share is never touched.
4. A step that loses out says so: "2 are here, kept for step 1 of Intake". People can then decide to take them.

### Earlier steps not ticked

- **Build now** = the first unticked step and those right after it, as long as each has all of its parts.
- A later step with all of its parts is listed separately, never as "build now".
- Sub-assemblies and systems start on their own; steps before them in the parent column don't hold them.
- A ticked step is never "waiting". If one of its parts is being made again, it says "1 part is being remade".

### Sub-assembly and system steps

They add up the steps inside, each part once, plus their parts that no step holds (listed as "Not in a step"). "Parts ready" means
all of it is here. With no steps inside, their whole parts list counts.

### Where a missing part is

| Shown | When |
|---|---|
| not released | Not Started, or the extra copies of a raised quantity |
| at the CNC (or Bambu, Zivudim…) | Released up to In Process or In Factory; the window shows the exact status |
| in post processing, at QA, being remade | Those statuses |
| not ordered | Bought: Not Started or Released |
| on the order list, on order, arrived | Bought: In Order List or Seen, In Route, Arrived |
| kept for step N | Here, but an earlier step gets it |

**Dates:** only orders have an expected date (`cots_delivery_date`, typed on the Order List), so only they show one, and a
past one reads "was due 12 Feb". Made parts have no expected date in the app, so none is shown. When the shelf is short and a
refill card orders the item, its status and date are used.

## 3. The reverse view, for Next up

One pure function in `src/lib/assembly/ready.ts`, over the same result:

```ts
blockingParts(r: Readiness): Map<string, Blocking> // by part id
type Blocking = {
  copies: number;  // copies steps still miss
  steps: number;   // unticked steps waiting on it (plain steps only, so nothing counts twice)
  lastFor: number; // of those, steps that miss nothing else: making it frees them
  first: number;   // the earliest of those steps, in build order
};
```

Suggested order for To Fab: `lastFor`, then `steps`, then `first`. "Kept for step N" isn't a blocker unless copies are really
missing. Part ids are unique, so several robots' maps can be joined. Next up decides whether and how to use it; nothing on To
Fab changes here.

## 4. How it is built

No migration, no new table, no Onshape calls, no new cost.

| File | Change |
|---|---|
| `src/lib/assembly/ready.ts` (new) | All rules above, pure: `makeReadiness(book, data)`, `kitOf`, `blockingParts` |
| `src/lib/assembly/ready.test.ts` (new) | One test per rule in section 2 and for `blockingParts` |
| `src/lib/data/assembly.ts` | Each part also carries copies here, In Robot, where it is, date and place. From reads already kept in memory (`liveStatusRows`, `usageOf`) and a few more columns |
| `src/components/assembly/ReadyLine.tsx`, `MissingWindow.tsx`, `KitList.tsx` (new) | The line and summary, and the two windows |
| `StepSlides.tsx` | Shows them. The windows load when opened |
| `src/app/dev/assembly/SandboxAssembly.tsx` | Made-up statuses, to try it |
| `src/config/hebrew.ts`, the `assembly-guide` tutorial and its `.he.ts` | Text |

**Size:** medium. The rules are the larger half; the page is one line, one summary and two windows.

## 5. Left out

- Expected dates for made parts (needs time estimates, 5.4).
- Ticking a step doesn't change In Robot or the shelf count, as today.
- Shared kit ticks (would need a table), a push when a step becomes ready, a printed kit.
- MCP: `list_assembly_steps` could give the same answer to a member's Claude later.

## 6. Known limit

Putting a bought part in the robot doesn't take it off the shelf count (idea list, section 2, item 4). The rules above follow
that. If someone recounts a drawer in the middle of assembly, the page will show bolts missing that are already in the robot.
Fix that before any stocktake during assembly.

It is also only as good as the steps: a system with no written steps shows its parts and what's missing, but not what to build first.

## 7. Question for Harel (answered 2026-12-24: no, it shows as "at QA")

1. **Does a part waiting for QA count as ready to assemble?** Suggested: no, it shows as "at QA". Today Send to assembly does accept it.
