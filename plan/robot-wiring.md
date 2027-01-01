# Wiring page

Harel, 2026-12-31: one session with Claude after the CAD is finished makes a robot's whole wiring and its instructions; the app is only
"where wiring members can view the instructions". Status: **built** (2027-01-01), tried on Blitzer in `/dev/wiring`.
What differs from the plan below (the code wins): the first tab is **Top view** (Harel: "see everything … and just a general tab to manage
everything"): the robot from above, progress, weight, every component in lists, steps, notes, versions. Ticks and "the CAD changed since" are in.
**Weight** (Harel: "so we can better check the total weight after CAD"): every wire, connector, tie and box is weighed and added to the robot's total;
estimates are marked and a weight typed from the scale replaces them on every robot. The panel is dragged wider by its edge; its lists then go two and three abreast (Harel). Not built: the Guide tab, Hebrew steps, "Wrong here", buttons per kind of wire.

How the wiring itself is made isn't here: it's in the team's private knowledge folder (`design/wiring.md` and `design/wiring/`), which every
session about the team reads. It ends with two files, and this page shows them:

- `wires.json` (60 kB zipped): every cable with its path, connectors, ties, channels, steps, cut list, parts, and what was assumed.
- `robot.bin` (3.4 MB zipped): the robot's 3D as it was when the wires were laid, made light enough for a phone.

Blitzer's two files exist, and a private page that draws them with our own viewer's stage and camera is tried. The app's page starts from it.

## The page: `/robots/<id>/wiring`

In the side menu under Assembly, only on a robot that has wiring. On a phone the 3D stays on top and the tab scrolls under it; on a PC they
sit side by side. 3D controls are the app's: same mouse and touch, view cube, full screen.

**3D.** Robot see-through, wires solid in their real colours. Buttons: See-through / Solid / Wires only, and the kind of wire (power, CAN,
network, signal). A slider per joint moves the mechanism and its loops. Tap a wire: it lights from end to end, with a card: label, from,
to, gauge, breaker, channel, cut length, the connector at each end. Tap a motor or a box: everything that goes to it.

| Tab | What's in it |
|---|---|
| Build | The steps as cards, one harness at a time. Open a card: the 3D goes to that place and lights only its cables. Done ticks |
| Cables | The cut list: gauge, colour, cut length, both ends. Grouped by gauge, for the bench. Each ticked when made |
| Map | The PDP drawn with what is on every channel, each CAN line in order, the network |
| Parts | Connectors, wire by the metre, ties, breakers, ready-made cables: how many of each |
| Guide | The same for every robot: how we crimp, splice CAN, tie, test, and the first power-up checklist |

What Claude assumed is marked "Assumed" on the cable or the box itself, with why, not in a list nobody opens.
The first power-up checklist comes from what went wrong on Kepler: a short to the frame, CAN reversed, a missing end resistor (60 ohm between
the CAN wires with both in), a dead CANcoder.

English and Hebrew: the app's words through the usual list, the steps and the guide written by Claude in both.

## How it's kept

- Both files go to R2 under `wiring/<robot>/<version>/`. The newest is shown, the one before is kept to go back to. About 4 MB a version:
  free, and no new service.
- One new table for the versions (robot, files, when, by whom, the check results, which CAD it was laid on), one for ticks.
- Ticks belong to a cable by its name and content: a new version keeps the tick of a cable that didn't change and clears the others, saying so.
- Sent by the Claude session through the app's MCP server: preview, confirm, like every other write, then the files straight to R2 by
  signed links (MCP itself carries no files today). Admins and CAD send; any team member ticks; viewing follows the project's access.
- Refused unless the checks passed: the sender states them and the server checks what it can (each channel once, every cable in a step, every
  cable with a length).
- **CAD changed since**: the page compares the robot's current 3D with the one the wires were laid on, and names the systems that moved. It
  doesn't lay anything again: that's a new session.
- No Onshape calls.

Two choices worth knowing:

- **Its own light 3D, not the CAD page's model.** The wires were laid on one exact CAD. Drawn over a newer one they'd go through parts and
  look wrong. It's also made light for a phone.
- **Its own steps, not the Assembly page's.** Those are edited by hand, a part at a time, tied to part counts. These arrive whole from Claude
  and are replaced whole. The Assembly page gets one line to here.

## Stages, as planned

1. **See it.** Table, sending, the page with 3D, Build, Cables, Map and Parts, on Blitzer. Includes the fix for a view that can go blank
   (`components/viewer/camera.ts`, a missing lower limit in its animation), as this page hits it.
2. **Use it.** Ticks on steps and cables, seen by everyone working; "CAD changed since"; Hebrew.
3. **Guide.** The general guide and first power-up. Needs photos or a short talk with whoever wires: how we crimp and with which tools.

Not in, unless Harel asks: editing wires in the app, approvals, cable labels on the sticker printer, comparing Parts with the shelf.

## What was open

1. Blitzer on the page for all members, or only for admins until he has checked it? Taken: admins first.
2. Should a member be able to press "Wrong here" on a wire, so the next session reads it? Taken: yes, in stage 2, as a short note on the cable.

## Not known yet

- Nothing was measured on a real robot: lengths, loops and connector places are computed. Ten lengths from a real Blitzer would say how much to
  trust the cut list. Until then the Cables tab says so.
- The hood's travel wasn't checked.
- Whether a fresh session gets the same quality from the saved method: only Blitzer was done, by the session that wrote it. Kepler is the test.
