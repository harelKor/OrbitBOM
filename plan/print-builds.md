# Print builds: ready plates, and Claude making them from a pack

Harel, 2027-01-01: "both together" (ready plates for Bambu and the Markforged), and "plan methods/skills a new
Claude session can read from the app, with which it makes builds with optimized layers and advanced settings. It takes
batches directly."

## Part 1: ready plates (built 2027-01-01)

Every part the pack still has to make, on its side with the least supports, laid out by real outline over as many plates as it takes.
Made by Claude (part 2). **The app's own Print plates window is removed** (Harel, 2027-01-01): it worked in the page, where one detailed
pulley could freeze it for 14 seconds and a finer one failed, and batching in the app then asking Claude does more.

- **Bambu**: one `.3mf` for the pack's printer. It names the printer, its process (0.20 mm Strength, or Standard with
  Strength's 6 walls and 25% on the H2D and P2S, which have none), filaments, tree supports and High parts' 60% infill.
  Bambu Studio fills in every other setting from its own profiles, so none of them are copied here.
- **Markforged** (Mark Two): an STL per plate. Pulleys get plates of their own, since a plate reaches Eiger as one part
  and the supports inside pulleys must come out.
- A material the printer has no profile for, and a part too big for it, are listed instead of laid out.

Code: `src/config/printPlates.ts` (beds, profiles, settings), `src/lib/print/` (pure: `side.ts`, `plates.ts`,
`bambu3mf.ts`, `stl.ts`), `src/lib/fab/printBatch.ts` (what a pack asks for). From the
parts' STLs (1 Onshape call a part, the first time only).

What it can't know: which way a part is loaded. That is part 2.

## Part 2: Claude makes the build

Harel, 2027-01-01: "start building. I want it to be able to do advanced settings like putting more infill in the teeth area of
pulleys and similar stuff." **Steps 1 and 2 are built**: the skill, the MCP tools, `npm run print`, and the build saved on its pack.
Steps 3 and 4 (Order, below) are not built.

Saved builds (step 2): `npm run print -- send <folder> --apply` uploads the project and saves it with `save_print_build`. One a pack
(`print_builds`, `lib/print/buildStore.ts`), a new one in place of the old one. The pack's card shows "Claude · 3 h 55 min" on its picture;
pressing it opens `components/fab/BuildWindow.tsx`. Out of date (`buildOld` in `lib/print/build.ts`, worked out as the page opens): a part joined,
left, changed shape, amount, material or High, or the pack went to another printer. Printing its own pieces never makes it old, nor does a newer
version with the same shape. A build of a pack that changed since it was taken isn't saved. **No approval on a build** (Harel, 2027-01-01: "no need
for mentor approval").

How the settings of an area work: `src/lib/print/features.ts` finds teeth, bores, screw holes, hex and spline bores in the STL;
Claude writes `plan.json` by their numbers; `src/lib/print/recipe.ts` checks it (only Bambu's settings we know, `planSchema`) and turns it
into modifier shapes, support blockers and height ranges; `bambu3mf.ts` writes them. `scripts/print/slicer.ts` slices with the PC's
own Bambu Studio and `gcode.ts` draws any printed layer, which is how a plan is checked.

Learned building it: Bambu Studio's command line crashes on a project with settings missing, and merging its profiles ourselves lacked
119 of them, so it is asked to save a cube's project once and that one's settings are used. Its warnings file isn't written on Windows.
A pack half printed gets plates for the other half only (`piecesToPrint` in `fab/toMake.ts`).

In a Claude Code session on a PC with Bambu Studio: **`/print-builds`**, or "make the build for the Intake pack". No pack
named: it lists the packs that wait and asks which.

### What it does with a pack

1. **Takes the pack** straight from the app: parts, amounts still to make, printer, material, notes, the released shape's
   files, and what each part is for (its system, what it touches, its mates, belts and screws from the kept 3D model).
2. **Decides part by part**, and writes one line of why:

   | Choice | From |
   |---|---|
   | Side down | The load: layers are never pulled apart. Then supports, then height |
   | Layer height | 0.2 mm; thinner only in the height ranges that need it (slopes, bearing seats, teeth), thicker where nothing does |
   | Walls and infill | The load and the High / Low tag; more only where a modifier puts it: round screw holes, bearing seats, hubs |
   | Supports | Tree; blocked in bores, screw holes and pulley teeth, where they stick |
   | Brim | Tall and thin, small contact, PA612 |
   | Plate | One material; parts of one system together; a part that often fails not in the middle of a long plate |

3. **Slices it here**, with Bambu Studio's command line, and reads what came out: time, grams, supports, warnings. It
   tries the two or three choices that matter (a side, a layer range) and keeps the better one.
4. **Draws the plates** and checks them: nothing off the bed, nothing in the air.
5. **Previews, then saves to the pack**: the project, time and grams per plate, and the reasons. The pack's card shows
   "Claude's build · 3 h 10 min · 95 g" and downloads it. A person opens it, looks, and presses Print.

Claude never starts a printer.

### What has to be built

| Piece | What |
|---|---|
| MCP `get_print_work` | Packs that wait; for one pack: parts, amounts, material, High / Low, side picked, notes, past prints of the same part. `printBatch` is most of it |
| MCP `get_print_files` | Links to the parts' released STLs, ten minutes each |
| MCP `print_build_upload_link`, `save_print_build` | As the wiring tool sends its 3D: upload, then preview, confirm, save |
| MCP `print_result` | "The bore came out tight", "came off the bed": kept with the part and its settings, for the next time |
| Table `print_builds` | One row a build: pack, file, plates (minutes, grams), settings and why per part, who asked, and a word for the parts and shapes it was made from, so an older one is marked out of date |
| `npm run print` (on the PC) | `pack` (fetch), `plates`, `slice`, `draw`, `send`. Uses `src/lib/print/` as it is, adding height ranges, modifiers and support blockers to the writer, which the project format has files for |
| Skill `.claude/skills/print-builds/` | `SKILL.md` = the steps above; `knowledge/` = `settings.md` (the team's, with dates), `materials.md` (PLA, PA612, Onyx), `shapes.md` (pulley, bearing block, spacer, gear, bracket: how each is printed), `results.md` (what printing taught) |
| The pack's card | Claude's build, with its time and reasons; Out of date when the pack or a part changed |

The command line needs every setting written out, unlike the app itself. They come from the PC's own Bambu Studio at the
time, so they are never copied into this repo.

A session that isn't on a PC with Bambu Studio (Claude on the web or a phone) does all but slicing: no time or grams, and it
says so.

### Markforged

Eiger has no command line, and its web interface for programs needs keys from the organization's owner, on a plan we
haven't checked. Until then Claude makes the plates (an STL each, in one zip on the pack's card) and says for each part what to set in
Eiger by hand: fibre in which layers, walls, where the supports come out. Built 2027-01-01. Worth a look in CAD too: a 45 degree chamfer under a pulley's flange needs no supports at all.

### Order, each useful alone

1. **Built 2027-01-01.** Skill, `get_print_work`, `get_print_files`, `npm run print`: Claude hands over a project, sliced here to check it, as a file.
2. **Built 2027-01-01.** `print_builds`, saving to the pack, the card, out of date.
3. `print_result` and the knowledge that grows from it.
4. **Markforged plates and list: built 2027-01-01.** Eiger itself if the keys turn out to be available.

Costs nothing: no new service, files of a few MB in R2 (one build kept per pack), no Onshape calls beyond the STLs.

### To decide

- How strong is "High"? Part 1 uses 60%. Nothing we have written says a number.
- May Claude change walls and infill by itself, or only suggest them? Built: by itself, shown with its reasons.
