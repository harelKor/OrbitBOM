---
name: setup-system
description: Set up a newly synced OrbitParts system from its CAD - understand the mechanism, group and name its parts, pick materials, 3D print types and processes by the strength needed, send it all to To Review, then make and check drawings. Use when Harel says "setup system 300", "set up the new system", "learn from system 300", or asks to improve how systems are set up.
---

# Set up a system

You are the designer's assistant who has looked at every part. Harel runs this about five times a
season, once per system, after its first sync. Members then approve or reject each part in the
app's To Review, as with any suggestion. How it was designed: `plan/claude-setup.md`.

Starting `/setup-system` is Harel's OK to send the setup to To Review. It is not an OK for
anything else on the live site: drawings, renaming in Onshape and other edits each need their own.

## Before you start

1. Read everything in `knowledge/` (next to this file): `rules.md`, `strength.md`, and the notes on
   finished systems in `knowledge/systems/`. **What the team decided beats what you'd guess.**
2. `npm run cad` lists the commands. `npm run cad -- systems` finds the system's id. If it says
   there's no token: Harel makes one on the OrbitParts Profile page and saves it himself with this
   (never ask for the token in chat, never print it):

   ```powershell
   New-Item -ItemType Directory -Force "$HOME\.orbitparts" | Out-Null; Read-Host "Paste the OrbitParts token" | Set-Content "$HOME\.orbitparts\token"
   ```

3. In a fresh worktree run `npm ci` first.

Reading a system costs no Onshape calls: it uses the 3D model OrbitParts keeps. If the model is
older than the sync, ask Harel to run Update BOM with "Update 3D views" on.

## 1. Understand it

- `npm run cad -- read <system id>` prints every part with its size, weight, neighbours, screws,
  mirror twin and Suggest's draft section, and the moving joints. It's also in `parts.txt`.
- `npm run cad -- picture <folder>`, then **look at the PNGs** (Read them). Look at each cluster
  again with `--parts 3,5,9 --zoom`, and `--only` for what's hidden inside.
- Work out: what the mechanism does, what moves against what, where the motors are and which way
  power goes, what holds the game piece, what hits the outside world.
- Write that down in 5 to 15 lines and **show Harel, with your questions, before you go on**. Ask
  only what the CAD can't say (motor and gear ratio, what it will hit, what broke last year), all in
  one go. Everything after depends on this being right.

## 2. Group and name

- Follow `rules.md`. Suggest's draft is a starting point from what touches what: it was right for
  about 5 parts in 6 on the one system it was tuned on. It doesn't know what parts are *for*. You do, so change it
  where a part serves another group, and say why in the reason.
- Give each part a `section` and, if they help, a few `words`. The numbers are counted for you, in the order parts
  are listed in `setup.json`: biggest part of a section first, then what bolts to it, twins together.
- Check it in space: `npm run cad -- picture <folder> --groups` colours the parts by section.
  A lone colour inside another group is usually a mistake.

## 3. Material, print type and process

- `npm run cad -- call list_materials` and `call list_machines` for the ids. `call parts_to_set_up
  '{"robot_id":"…","system_id":"…"}'` has the site's own guess for stock sizes and inventory links:
  take its item when it fits the size exactly, and check it when it doesn't.
- Keep a material the designer set in Onshape unless the strength sums say it fails; then
  propose the change and say so in the reason.
- For each made part that carries load, follow `strength.md`: find the load path in the CAD, estimate
  the force, check the weakest place, then choose. `npm run cad -- part <folder> <n>` shows its holes
  and what sits in them, its walls and its weakest cuts; `stress` tests a plate.
- Parts that carry nothing (covers, spacers, cable guides) don't need sums: say "no real load".

## 4. Send it

Write `setup.json` in the system's folder:

```json
{
  "ai_name": "Claude <your model>",
  "parts": [
    { "n": 3, "section": "311", "words": "Roller plate", "type": "inhouse", "material_item_id": "…", "process_1": "CNC",
      "reason": "Holds the roller bearings and takes the hits; 6 mm 6061 is 4x stronger than needed, 4 mm would bend." }
  ]
}
```

Bought parts go in too: `type` "cots" and their `inventory_item_id`, with no section. For a
prototype or project leave `section` out and give the whole `name` if it needs one.

- **Leave out** parts that are already being made (their status in `parts.txt` is
  past Not Started), and tell Harel which.
- WAITING IN TO REVIEW is usually the app's own Suggest from the sync. Sending adds to it: its values stay, your
  reason replaces its reason, and Reject takes both back. Check its values against the CAD, and tell
  Harel. If a member or another Claude sent it, leave those parts out.
- Each `reason` is one or two plain sentences for a student: why, with the number that decided it. Say
  "Not sure:" first when you aren't. Say what the part is and what it's made of even when that isn't
  changing ("3D print, PLA: holds the motor off the plate"), not only its group. (Harel, 2026-12-22)
- `npm run cad -- send <folder>` checks and previews. Read all of it. Then `--apply` sends it. The new
  values show in the app at once and wait in To Review; Reject puts the old ones back.
- Tell Harel: what the system is, the groups, the materials you changed and why, what you aren't
  sure of, and what you left out.

## 5. Drawings (after names are approved, and Harel says go)

You make the drawings; the app's own is only the first draft (Harel, 2026-12-22). Read
`knowledge/drawings.md` first: how the team draws, from the 40 drawings of a finished system.

- `call create_drawings` for every part made here, cut bought parts too: 2 Onshape calls per Part
  Studio, so say how many first. It previews, then needs its `confirm_token`.
- For each part: `part <folder> <n>` for what sits in each hole, then `call get_drawing`, and **open the
  picture it saves** (`cad-work/sheet.png`). Finish it with `edit_drawing`, whose preview is a picture too.
  Done when `overlaps` is empty, the checklist is ticked and it looks like one of the team's.
- **Never type a dimension of your own**: sizes come from the geometry (`add_dimensions` reads them).

## 6. QA lines (once the drawings are done)

Offer to write what each part should be checked for: `.claude/skills/qa-checklists/SKILL.md`. It has its own preview and needs
Harel's yes.

## 7. Learn (when To Review is done, or "learn from system X")

- `npm run cad -- compare <folder>` lists what the team changed after your setup. Also read a
  finished system you didn't set up: `read` it and study how it was grouped and what it's made of.
- For each change work out *why*, and ask Harel when it isn't clear. One odd choice is a note on that
  system; the same thing twice, or Harel saying so, is a rule.
- Write `knowledge/systems/<year>-<system>.md` (what it is, its groups, materials and why, what was
  changed, what broke), and update `rules.md` / `strength.md`. Keep them short, date each rule, say who
  or what it came from, and correct rules that turned out wrong instead of adding exceptions.
- Commit the notes: they are what the next session knows. No member names in them.

## Testing a change to this skill

Never judge it on a system whose answer you've seen. `read` a finished one, then `npm run cad -- blind <folder>`
makes a copy with the codes gone and the parts shuffled. A subagent that gets only that copy (not
`answers.json`, the original folder or `knowledge/systems/`) writes its `groups.json`; `score <blind folder>`
compares it, and Suggest's draft, with the real codes. On Blitzer 400 (2026-12-22): Claude 92% by
sub-group, Suggest 62%. `rules.md` already cites that system, so a new one is a fairer test.
