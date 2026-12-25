# Robot issues (plan, 2026-12-24)

**Status: built 2026-12-24, deployed 2026-12-25 yet.** Harel: "build it. it should be only for "playing" robot": the button,
page, menu item, dashboard line and every write need the robot in the Playing phase, and "Fix on the other robot"
shows only when that robot plays too. Repair jobs are in the app, as recommended below. Where this differs from the
code, the code wins. Idea 6.2. Wanted before
the first event of 2027. Read at commit `7b87fd4`.

## Why

- Open since the 2025 build debrief: repair jobs with a description, a file to make and an owner.
- The pit debriefs say spares were made in place of fixing the cause.
- What breaks is reported today in a Slack faults channel: a photo, one line, then a talk in the thread. Whether a
  spare was left, who took it and why it broke are usually missing. The robot tasks list in Slack holds 6 tasks, all
  done, none with a description.

## What the user sees

**1. This broke.** A button in the part window. A small window opens, made for a phone:

- Take photo. One line: what happened. A photo or a line is enough to save.
- Match / Practice / In the pit. The event and match number are optional, and the event is remembered on that phone.
- How many broke (1 unless changed).
- "Broke before: 3 times, last on 12 March (Robot B)", with those issues one tap away.
- What goes in its place, with the best choice already picked:

| Situation | Choice offered |
|---|---|
| A finished spare is there | **Use a spare (2 left, 1 after this)** |
| A bought part, no spare copy, some on the shelf | **Take one off the shelf (5 left)** |
| Nothing ready | **Make a new one**: released to its machine, like Fabricate spare |
| It can be fixed | **Repair this one**: no counts change |
| Not known yet | **Decide later** |

**2. The job.** Every issue is a job with an owner. "I'm on it" takes it, or pick a member, who gets a notification.
It shows the part to make with its live status and its Download menu (the CAD file, DXF and drawing it already has).

**3. Four states:** Open → On it → **Fixed** (the robot works) → **Closed** (we know why). Closing asks two things:

- **The cause:** Too weak / Material or print / Assembly, screw or glue / Wear / Hit / Not known, and a line of text.
- **What we change:** Make it stronger / Something else, in words / Nothing, with why.

A fixed issue with no cause stays on the list under "Fixed, cause missing". That is the point of the feature.

**4. Two more buttons on an issue:**

- **Make it stronger** writes a CAD comment on that part ("Broke 3 times. …"), in the normal comment flow. The issue
  shows the comment's state.
- **Fix on Robot A too** opens a linked issue on the other robot, on the matching part. It takes no spare there and
  doesn't count as a breakage. From Robot A it offers Robot B.

**5. The Issues page** of a robot, in the side menu under Assembly with the number still open, and a line in the
dashboard's Assembly box. Three tabs:

- **Open:** Broken, On it, Fixed with cause missing. Filter by system and by mine.
- **Closed.**
- **Lessons:** the season's closed issues from all its robots, by system, the parts that broke most first: what
  broke, how many times, why, what changed. Copy list puts it in a debrief.

**+ New issue** on that page is for anything that isn't one part: a system, wiring, or the whole robot. It can also be
"something to change" where nothing broke, which the Slack channel gets a lot of.

## Rules

| Who | Can |
|---|---|
| Any member with a team | Open an issue, take or give it, use a spare, mark Fixed |
| CAD Team, mentors, admins | Close it (cause and change), reopen a closed one |
| Its reporter while Open, or an admin | Delete it (to Recently deleted); the spare or shelf count goes back |
| No team yet | Read |

Every action checks this on the server. The page uses `requireProjectMember`, like the robot's other pages.

**Counts, always through the shared helpers, in one transaction with the issue:**

- **Spare used:** the spare copy's In Robot count goes up (`applyEachPartChanges`, `add: { inRobot }`). The app
  already counts that as a used spare, so "Fabricate N more" appears by itself. The part's own status and count don't
  change: the spare fills its place.
- **Off the shelf:** `moveStock` with the reason "broke", which exists already.
- **Make a new one:** a released copy of the part, by the code behind Fabricate spare, for the number that broke. The
  part's In Robot count drops by that number, so Assembly shows 3/4 in. "It's in the robot" on the issue puts both
  counts right and marks it Fixed.
- The part is **not** set to Reproduction. That would remake every copy, when one of four broke.
- Robot B keeps no spares (Harel, 2026-12-16), so there it is mostly Make a new one. That copy wears the Spare tag
  too, and is only for the broken one, not kept stock.

**Broke before** matches the same CAD part (`did:eid:partId`, the same on Robot A's and B's branches), else the same
part row, else the same part code without its letter. A spare counts as its part.

**Notifications:** one new kind, Robot issues, on for everyone: a job given to you, and a new issue on your system.

## Data: one table, `robot_issues`

| Field | What it holds |
|---|---|
| `robot_id`, `system_id`, `part_id`, `part_key`, `part_name` | What it is about. Key and name stay if the part goes |
| `about` | part / system / wiring / robot |
| `kind` | broke / change ("something to change", and Fix on Robot A too) |
| `what`, `photos` (up to 4), `quantity` | What happened |
| `happened_at`, `during`, `event`, `match` | When: match / practice / pit |
| `state` | open / on_it / fixed / closed |
| `owner_id`, `reported_by`, `fixed_by`, `closed_by` and their times | Who and when |
| `fix` | spare / shelf / make / repair / null (not decided) |
| `fix_part_id`, `fix_count`, `out_count` | The spare or new copy, how many it took, how many left the robot's count (what Delete puts back) |
| `cause_kind`, `cause`, `change`, `lesson` | Why it broke and what we do now |
| `comment_id`, `from_issue_id` | The Make it stronger comment; the other robot's issue |

One migration: the table, row level security, its cache triggers. The next free number is 0132 today, and other
branches will want it too. The table also joins the backup and Recently deleted lists. Photos are shrunk on the phone
as for inventory, to `issues/photos/` in R2. Nothing costs money.

**For the pit page:** `brokenParts(year)` in `src/lib/issues/broken.ts` gives each part that broke: key, name, system,
robots, times, last date, spares left. The pit page's own lists stay in its plan.

## Files

- **New:** `src/lib/issues/` (rules and states, broke before, the database actions, `broken.ts`, their tests),
  `src/lib/data/issues.ts`, `robots/[robotId]/issues/page.tsx`, `issues-actions.ts`, `src/components/issues/` (This
  broke window, card, issue window, lessons), one migration.
- **Changed:** `schema.ts`, `spares.ts` (a copy for a broken part), `inventory/photo.tsx` (upload to another folder),
  `PartDetails.tsx` (button, "Broke 3 times"), `LeftNav.tsx`, the dashboard's Assembly box, `config/push.ts` and
  `lib/push/`, `trash.ts`, `backup.ts`, `cache.ts`, `hebrew.ts`, `CLAUDE.md`.
- **Reused as they are:** `applyEachPartChanges`, `moveStock`, `addComment`, `findTwin` with `matchTwinParts`,
  `deleteToTrash`, the part window's Download menu.

## Left out

- **Saving with no internet.** The window keeps the photo and text and offers Try again. Saving later is idea 7.4.
- **Posting to Slack by itself** (7.1). A Share button sends the issue's line and link instead.
- A chat inside the issue, due dates, robot code bugs, sticker scanning (5.2 can open this window later), Claude tools.
- Copying past years' failures in from `design/lessons.md`: "broke before" starts empty this season.

## Size

Medium: one table, about 12 new files, 13 changed. Order: table, rules and tests; This broke and the job; the page,
closing and Lessons; the two extra buttons and notifications. It is usable after the second step.

## For Harel to decide

**Do repair jobs move from Slack into the app?** Recommended: **yes, the jobs; no, the talk.**

- Anything broken or to change on a robot is opened in the app, which holds the owner, the file, the state and the
  cause. The robot tasks list in Slack stops being used for repairs.
- The faults channel stays for talking and for "come see this", with the issue's link shared into it.
- Jobs that aren't about a robot (field parts, tools, people) stay in Slack.

If the answer is no, build less: This broke with the spare, the cause and Lessons, with no owner and no On it state, so
there aren't two job lists.
