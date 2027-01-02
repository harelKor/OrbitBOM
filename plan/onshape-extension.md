# The extension in Onshape

Harel, 2027-01-01: our own browser extension inside Onshape, useful while CADing, with the updates and comments there too.
Not a copy of FRCShaper. Ranked by what helps in general, not by the time of the season (Harel, same day).

## What it does
- **Strip** in the corner of the 3D view. Nothing picked: one line with the robot and system, and it opens the window.
  A part picked: picture, name, status, made / needed, material, and a warning when a change means making it again (being
  made, made) or it's on order. Its open comments, and "Comment here".
- **Hole sizes**: a round edge or wall picked says which of the team's sizes it is, or that it's nearly one. "Check holes"
  (Tools) in a Part Studio reads the picked part, or all of them, and pins every hole that is nearly a size of ours.
- **Comments as pins** on the real model. They follow their part, in the assembly and in its Part Studio. A new one goes on
  the part, the point and the view, so the CAD page opens it from the same side.
  A pin pressed opens its comment beside it, as on the CAD page (Harel, 2027-01-01): a third frame, `/onshape/panel/live/comment`, which the strip hands what it
  knows (`pop`, bridge 3) and `ui.js` keeps on the pin. The model stays where it is ("Its view" turns it); pressing the model closes it, unless a reply is half written.
- **Status dots** on the rows of Onshape's own list. Not started = no dot.
- **Window** (Alt+O): the panel's pages as they are (Update BOM / CAD, comments, insert). It never changes page by itself,
  as an update may be running in it: after a change of tab it offers "Show this tab".

- **One structure** (Harel, 2027-01-02: "currently its a little confusing and odd"): every page has one head (`Head.tsx`: back, its name, the robot and system, who is signed in); Tools and the window's first page are one list (`pages.ts`: what's updated, what's made, what's looked at); Update BOM and Update CAD are two buttons at once; a list is always To update, then what needs something, then Up to date, each row `V8 → V9` with its button, "What changed" under it.
- **Derives** (Tools; "Links" at first): every Derive of the open document, its version, what's behind, What changed, Update one or all, Insert from Basepart (through one
  "From Basepart" tab), Take from another system, Send to systems (an Onshape version with a line), who takes from here. Refuses a circle.
- **Updates**: Update BOM / CAD / Basepart with the changes coloured on Onshape's model (each row's dot is its colour there), what changed first, then new interferences and weight, Commit always in sight; a row goes to its part, Before / After slider, warnings at their place.
- **Neighbours**: other systems drawn half see-through over the open one, in their own CAD colours (Harel, 2027-01-01), and the nearest distance to a picked part. Nothing goes into the document.
- **Systems** (the whole robot's assembly): the strip itself lists what to update and what isn't in, each with Update / Insert, Update all and Put back (Harel, 2027-01-02: "make it only easier to insert the systems into the assembly and update them directly"). The page has every system, what changed, "Put it in its place". Insert goes at the origin in one mate group. One change of a robot at a time, whichever of the two is pressed (`robot/useSystems.ts`).
- **Names**: the model coloured by section, press parts to number them, Suggest, Apply to both sides.
- **Comments**: Alt+M on what's picked, with the edge linked and Onshape's own picture; only when Picture or Snip is pressed (Harel, 2027-01-02); pressed, it opens over most of the screen to draw on; fixed in which version. No "For" (Harel, 2027-01-02).
- **A part's own window** (2027-01-02): its name in the strip opens OrbitParts' real part window over the model (`panel/part`), editing included. The strip's frame grows over the page and is see-through but for its windows (`data-over`, `live/useOver.ts`). Other pages of the app open in a tab.
- Each change of the document has a Put back, kept on the device, which refuses when somebody changed it since.

## How it's built
- `extension/onshape.js` runs in Onshape's page and is the only file with Onshape's inside names. It changes only the open
  document, by the short list `WRITES`, when a member pressed a button. `extension/ui.js` makes the frames and draws the pins. No permissions, no keys, no server calls of its own.
- Everything written or pressed is our page `/onshape/panel/live` in a frame: it has the panel's sign-in, and it changes with a
  deploy. Chrome doesn't let an extension run code from a site, so whatever sits in the extension needs a new copy on every PC.
- The two talk over a `MessageChannel` the extension hands the frame, which Onshape's page can't hear. Words:
  `src/lib/panel/bridge.ts`. Old extensions stay out there: add words, don't change them.
- Data: `POST /api/panel/live` (`src/lib/data/panelLive.ts`), our database only. Every 30 s, with a word so nothing is sent when
  nothing changed.
- What's read from Onshape goes through the member's own open page, which doesn't count toward the team's yearly calls. Saving a
  comment asks for the version as the panel does (1 call at most, when the kept list is over two minutes old).
- A newer version of a Derive gives its parts other ids. Everything that compares two states pairs parts by tab and name (`src/lib/versions/sameParts.ts`).
- Sizes: `src/config/holeSizes.ts`. "Nearly" = within 0.35 mm.

## Installing
`/extension` on the site gives the zip and the steps. Chrome → `chrome://extensions` → Developer mode on → Load unpacked → the folder. Developer mode has to stay
on. A PC with an older copy keeps what it had, and the strip says a new one is out.

## Tried
In real Onshape on copies of one real system and a test robot (2027-01-01): all of the above through the window's own buttons, with Put back. "Near" agreed with
Onshape's own distance within 0.11 mm on 16 pairs. Not tried: a prototype's Part Studio in Names, and a robot with Robot A / Robot B branches.

## Not in it yet
Filling holes with screws, one-press team sizes, release and set-up in place, a belt and gear calculator. The first two change the
document: how to do it so Ctrl+Z takes it back is in `extension/NOTES.md`.
