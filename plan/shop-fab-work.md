# Shop Fab: Work and Plan (2026-12-25)

**Status: built on the branch `claude/shop-fab-work-view`, waiting for Harel to try it. Not on `main`,
not deployed. No migration.** Asked for on 2026-12-24: "optimize a structure/UI to make it as simple
and intuitive as possible for build team to use it".

## Why

One page served two jobs. Whoever hands work out needs every part by status; whoever stands at a
machine needs one answer: what do I make now. On the demo robot (27 parts in the shop, 390 px wide):

- The page was 11,042 px, 13 screens. The first part began 60 % down the first one.
- A machine's filter went by every machine a part will visit (FAB-11): CNC listed two plates that
  were still on the laser.
- A part that had finished one machine and waited for the next (Released P2) sat in In process,
  and ＋ Fab couldn't pick it unless QA came between. At Countersunk and Bending nothing was ever
  waiting to start, and nobody could take it.
- A laser batch stayed In process until its parts had been countersunk and bent, on the laser
  operator's list all that time.
- + on a loose Released part started it with nobody's name on it.
- Nothing said a part had no drawing, though the shop works from the drawing on the phone.
- The card didn't show the system, which decides the drawer the part goes to at the end of the day.

## What it is

`ShopFab.tsx` switches between **Work** (`src/components/fab/work/`) and **Plan** (`FabView`, unchanged).
Build mode opens on Work, the others on Plan; each device remembers its pick.

- **A job is one machine's work** (`workModel.ts`, `jobsOf`): a batch's parts still at its machine, or
  the loose parts of one stock at a machine. Read from the counts and batches, nothing new is saved.
- Machine buttons count jobs at the machine **now**. Under them: Being made, Up next (a batch),
  Free to take (loose), On the way here (folded).
- The job (`JobPage.tsx`, `?job=` in the address, so Back closes it): Find the material, the machine's
  file (`toolsFor`: DXF for the laser, G-code and Auto Layout for CNC plates), each part's drawing,
  note, system and count, and one big button: Take / Start / Finish / Take over.
- **Finish** (`finishFabParts`, rules in `lib/fab/finish.ts`) counts what's left, asks whether the
  parts need cleaning up, moves them on, and says where to put them. One save, so one Undo.
- **End of day** lists everything half made by system, for the In Process drawers.
- **Report a problem** adds a line to the part's note.
- The screen stays on while a job is open (`useWakeLock.ts`).
- `/go/fab?machine=cnc` opens Shop Fab at a machine: the address for a QR sticker on it.
- A job nobody started for 5 days or more says how long it has waited (`stuckFor`).
- "Up next" follows Plan's order (`batchOrder`: priority, what assembly waits for, oldest), and the sheet
  questions (Which sheet? Keep the offcut?) are asked in Work too (`useSheetAsk`).
- Notifications: your name put on a batch, and a part you made that failed QA (`config/push.ts`).

## Changed for everyone

`createFabBatch` (＋ Fab, drags and Take):

- a part in a Shop Fab batch at *another* machine leaves it for the new batch, instead of being
  refused. It is at the new machine by then (`fabBatchRefusal` checks), as after a QA in between;
- a part already In process keeps its count when it goes into a batch as In process.

## For Harel to decide

1. Merge it, and should the Build Team open on Work?
2. "Free to take": may anyone take released parts, or only what a lead put in a batch? Now anyone,
   as with ＋ Fab before.
3. Start puts one's name on a batch nobody has. Take over replaces someone's. Is that all right?
4. The tutorial `work-at-a-machine` has no clips yet.

## Next, not built

- Notifications for the Build Team (a batch given to you, a part back from QA). Needs the maker as a
  member id: `part_groups.made_by` is a name.
- Post Process pieces one by one in Work (Plan has − / +; Work checks a whole part off).
- Start and Finish times are in `part_history`: how long a job takes, per machine.
