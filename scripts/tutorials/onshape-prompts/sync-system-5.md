# Recording prompt: `sync-system-5`

You are recording **one short screen clip (5–25 seconds) inside Onshape** for a tutorial in OrbitParts, FRC team 1690's parts app. It shows step 5 of the tutorial *Link and sync a system from Onshape*: **Check the changes and commit them**. You know nothing else about this app, and you don't need to: follow these steps exactly, at a calm human pace, and stop if anything looks different.

> **Needs Harel's OK and the Tutorial Demo set-up.** This clip presses something that changes OrbitParts or Onshape data, or spends the team's Onshape API calls. Only run it on the **Tutorial Demo** robot in OrbitParts and the Onshape document Harel copied for tutorials (its name starts with **Tutorial Demo**), and only after Harel says in this chat that you may. If either isn't there, or he hasn't said so, stop and ask.

## Before you start (check, don't fix)

- Use the **Claude in Chrome** extension in Chrome. Harel has already signed this Chrome in to Onshape and to the OrbitBOM panel. **Never type a password, never sign in, never pick a Google account.** If a sign-in page, an account chooser or a *Sign in* button in the panel shows up, stop and ask Harel.
- Close every other tab, so only Onshape is open. Resize the window to **1280 × 800**.
- Nothing personal may be on screen: no emails, no real people's names, no notifications. Onshape's top-right account menu should show the recording account Harel set up; if a real person's name or email shows anywhere (account menu, document owner, comments), stop and ask Harel.
- Close Onshape popups and tips ("What's new", tours) before recording.

## Safety: the panel is the team's live app

The **OrbitBOM** panel on the right of Onshape is the team's real, live OrbitParts site, not a test copy. Hovering, scrolling, opening lists and tabs are fine. **Do not click** any of these unless this prompt's *You may press* list names it: Sync as system Final / Basepart, Sync as robot …, Replace as …, Use this document for … Batch Layouts, Update BOM, Update CAD, Update Basepart, Rebuild 3D model, Commit changes, Commit CAD, Commit Basepart, Insert, Update (on *Inserted here*), Save Geometry, Add comment, Reply, any status pill choice, ✓ Done, Start DR / Finish DR, Create version, Delete, Disconnect. Don't edit the Onshape model either (no dragging parts, no editing features) unless the set-up below says so.

**You may press** (Tutorial Demo only): Update system; Update BOM; Commit changes (only if Harel said so for this clip).

## What to have open

The Tutorial Demo document's linked assembly, AFTER Harel (or you, if he asked) made a small change in its Part Studio, for example lengthened one plate by 10 mm.

## Set up (not recorded)

1. Open the linked assembly and the OrbitBOM panel.
2. Click **Update system**, then **Update BOM** (this spends a few Onshape calls). Wait until the **Changes in Onshape** window opens. Do not record this part.
3. If it says *BOM is up to date with Onshape*, there's no change to show: stop and tell Harel.

## Record

Start the GIF recording with the extension's GIF recorder (`gif_creator`: start recording, take a screenshot right away so the first frame is the starting state). Move the pointer in smooth, slow paths, type at about 4 letters a second, and wait where it says so: someone watches this on a phone and must be able to follow.

1. Start recording with the **Changes in Onshape** (Commit) window open. Wait 1 second.
2. Click one row marked **Modified** to open it; its before and after 3D views show. Wait 3 seconds.
3. Click the row again to close it.
4. Click the **What changed (optional)** box and type `Longer intake plate` slowly.
5. Point at the ticked box **Update the 3D views and pictures too** for 1 second (leave it ticked).
6. Move the pointer onto **Commit changes** and hold it 2 seconds (cost popup).
7. Only if Harel said this clip may commit: click **Commit changes** and wait until the window closes and the note on the tile says *Committed as …*; wait 2 more seconds. Otherwise stop here.

Last frame: the success note on the tile, or the pointer on **Commit changes**.

Then take one more screenshot, stop the recording, and export it with the click and pointer indicators on and the progress bar and watermark off.

## Save

Name the file **`sync-system-5.gif`** and download it (it lands in Chrome's Downloads folder). Tell Harel the file's name and anything that went differently. He puts it in the OrbitBOM repo as `scripts/tutorials/clips/sync-system/5.gif`.
