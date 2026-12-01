# Recording prompt: `update-cad-2`

You are recording **one short screen clip (5–25 seconds) inside Onshape** for a tutorial in OrbitParts, FRC team 1690's parts app. It shows step 2 of the tutorial *Update the CAD or the Basepart*: **Look through what changed**. You know nothing else about this app, and you don't need to: follow these steps exactly, at a calm human pace, and stop if anything looks different.

> **Needs Harel's OK and the Tutorial Demo set-up.** This clip presses something that changes OrbitParts or Onshape data, or spends the team's Onshape API calls. Only run it on the **Tutorial Demo** robot in OrbitParts and the Onshape document Harel copied for tutorials (its name starts with **Tutorial Demo**), and only after Harel says in this chat that you may. If either isn't there, or he hasn't said so, stop and ask.

## Before you start (check, don't fix)

- Use the **Claude in Chrome** extension in Chrome. Harel has already signed this Chrome in to Onshape and to the OrbitBOM panel. **Never type a password, never sign in, never pick a Google account.** If a sign-in page, an account chooser or a *Sign in* button in the panel shows up, stop and ask Harel.
- Close every other tab, so only Onshape is open. Resize the window to **1280 × 800**.
- Nothing personal may be on screen: no emails, no real people's names, no notifications. Onshape's top-right account menu should show the recording account Harel set up; if a real person's name or email shows anywhere (account menu, document owner, comments), stop and ask Harel.
- Close Onshape popups and tips ("What's new", tours) before recording.

## Safety: the panel is the team's live app

The **OrbitBOM** panel on the right of Onshape is the team's real, live OrbitParts site, not a test copy. Hovering, scrolling, opening lists and tabs are fine. **Do not click** any of these unless this prompt's *You may press* list names it: Sync as system Final / Basepart, Sync as robot …, Replace as …, Use this document for … Batch Layouts, Update BOM, Update CAD, Update Basepart, Rebuild 3D model, Commit changes, Commit CAD, Commit Basepart, Insert, Update (on *Inserted here*), Save Geometry, Add comment, Reply, any status pill choice, ✓ Done, Start DR / Finish DR, Create version, Delete, Disconnect. Don't edit the Onshape model either (no dragging parts, no editing features) unless the set-up below says so.

**You may press** (Tutorial Demo only): Update system; Update CAD.

## What to have open

The Tutorial Demo document's linked assembly, after a small CAD change since its last CAD update (for example one plate made 10 mm longer and one extra screw added).

## Set up (not recorded)

1. Open the linked assembly and the OrbitBOM panel.

## Record

Start the GIF recording with the extension's GIF recorder (`gif_creator`: start recording, take a screenshot right away so the first frame is the starting state). Move the pointer in smooth, slow paths, type at about 4 letters a second, and wait where it says so: someone watches this on a phone and must be able to follow.

1. Wait 1 second on the tiles.
2. Click **Update system**, then **Update CAD**. The tile shows *Checking Onshape for changes…*; wait until the window **Update CAD: changes in Onshape** opens (this can take 10–30 seconds: keep recording).
3. Point at the coloured chips at the top (for example *1 changed*, *1 added*) for 2 seconds.
4. Click one row marked **Changed**. Its **Before → After** 3D previews load. Wait 3 seconds.
5. Drag slowly with the right mouse button on the **After** preview to turn it a little. Wait 1 second.

Last frame: the Commit window open with one change unfolded. Do not commit; go straight on to update-cad-3 with the window still open.

Then take one more screenshot, stop the recording, and export it with the click and pointer indicators on and the progress bar and watermark off.

## Save

Name the file **`update-cad-2.gif`** and download it (it lands in Chrome's Downloads folder). Tell Harel the file's name and anything that went differently. He puts it in the OrbitBOM repo as `scripts/tutorials/clips/update-cad/2.gif`.
