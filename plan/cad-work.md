# CAD work: the CAD Team's page (2026-12-25)

**Status: built on the branch `claude/orbitparts-improvements`, waiting for Harel to try it. No migration.**

## Why

What a designer owes was spread over six places: comments on the CAD page, QA in a dashboard box, changed
parts on tags, suggestions in To Review, drawings and Release behind select modes on the system page. On a
phone the robot's page was 39,400 px long.

## What it is

`/robots/<id>/cad-work` (`components/cad/CadWork.tsx`), for the member's own system at first (`?system=`),
in the order of who waits: Comments, QA, Changed, then the way to Release: Set up, Drawings, Release.
`lib/cad/work.ts` (tested) says which one step a part is in: a part is in Release only once it has a
machine, a material and a checked drawing where its kind needs one.

- The windows are the ones the app already had: the QA checklist, the Release window, the drawing editor,
  the Commit window. The page only brings them together.
- Show in 3D opens the CAD page on that comment (`?comment=`).
- A bar on top says which systems have a BOM check waiting to be committed. It never calls Onshape itself.
- **Menus by team** (`NAV` in `LeftNav.tsx`): each team's pages first, the rest under More. Edit sees all.
- **Home** opens with the team's own page as one button (Shop Fab / CAD work).
- The robot page's All parts is folded on phones (`PhoneFold`): 39,400 px → 1,300 px.
