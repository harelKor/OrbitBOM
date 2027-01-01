# The extension in Onshape

Harel, 2027-01-01: our own browser extension inside Onshape, useful while CADing, with the updates and comments there too.
Not a copy of FRCShaper. Ranked by what helps in general, not by the time of the season (Harel, same day).

## What it does
- **Strip** in the corner of the 3D view. Nothing picked: one line with the robot and system, and it opens the window.
  A part picked: picture, name, status, made / needed, material, and a warning when a change means making it again (being
  made, made) or it's on order. Its open comments, and "Comment here".
- **Hole sizes**: a round edge or wall picked says which of the team's sizes it is, or that it's nearly one. "Check holes"
  in a Part Studio reads the picked part, or all of them, and pins every hole that is nearly a size of ours.
- **Comments as pins** on the real model. They follow their part, in the assembly and in its Part Studio. A new one goes on
  the part, the point and the view, so the CAD page opens it from the same side.
- **Status dots** on the rows of Onshape's own list. Not started = no dot.
- **Window** (Alt+O): the panel's pages as they are (Update BOM / CAD, comments, insert). It never changes page by itself,
  as an update may be running in it: after a change of tab it offers "Show this tab".

## How it's built
- `extension/onshape.js` runs in Onshape's page and is the only file with Onshape's inside names. It reads; nothing in it changes
  a document. `extension/ui.js` makes the two frames and draws the pins. No permissions, no keys, no server calls of its own.
- Everything written or pressed is our page `/onshape/panel/live` in a frame: it has the panel's sign-in, and it changes with a
  deploy. Chrome doesn't let an extension run code from a site, so whatever sits in the extension needs a new copy on every PC.
- The two talk over a `MessageChannel` the extension hands the frame, which Onshape's page can't hear. Words:
  `src/lib/panel/bridge.ts`. Old extensions stay out there: add words, don't change them.
- Data: `POST /api/panel/live` (`src/lib/data/panelLive.ts`), our database only. Every 30 s, with a word so nothing is sent when
  nothing changed.
- What's read from Onshape goes through the member's own open page, which doesn't count toward the team's yearly calls. Saving a
  comment asks for the version as the panel does (1 call at most, when the kept list is over two minutes old).
- Sizes: `src/config/holeSizes.ts`. "Nearly" = within 0.35 mm.

## Installing
Chrome → `chrome://extensions` → Developer mode on → Load unpacked → the `extension` folder. Developer mode has to stay on.

## Not in it yet
Filling holes with screws, one-press team sizes, release and set-up in place, a belt and gear calculator. The first two change the
document: how to do it so Ctrl+Z takes it back is in `extension/NOTES.md`.
