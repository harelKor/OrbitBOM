# What the proof taught us (2027-01-01)

Tried in a private test document. What the extension does: `plan/onshape-extension.md`. Onshape's inside names can change any day.

- **Calls to Onshape** go through its own `$http` (it adds the safety header); a plain `fetch` POST gets 401.
- **Changes through the REST API can't be undone** with Ctrl+Z. Changes sent as Onshape's own messages can.
- **Message classes:** module 11673 on 2027-01-01. Find the module by the text `getMessageName(){return"ui.GBTUiUndo"}`, and a class by
  `prototype.getMessageName()`, never by its short key: those change with every Onshape update. Send with
  `DocumentConnectionService.callAndPromise(message)`.
- **Change a size:** `GBTUiQuickEditFeature` with `featureChange` = `liveParameter.makeBooleanParameterChangeEdit(false)`, whose `newNode` is a clone of the
  parameter with the new `expression` and the same `nodeId`. One Ctrl+Z.
- **Insert a part:** `GBTUiQueryInsertablesForConfiguration` (`filter.includeParts = true`, or the list comes back empty), then
  `GBTUiAssemblyInsertOccurrence` with the part in `insertables`.
- **Mate it:** `GBTUiCreateInferencedMate` with two `queries` (hole, screw), `addToModel = true`. The centres of a picked hole come from
  `GBTUiGetCoordinateSystemInference`. `flipPrimary = true` kept both parts the same way up. It moved the plate, because the plate was free.
- Insert and mate are **two** Ctrl+Z presses. An undo button of ours takes both: event `command:undoChanges` with `2`.
  `GBTUiCreateMultipleInferencedMates` takes both in one message, but only the insert arrived, even with a mate connector on the screw.
- **Selection:** clicks add to it, Space clears it, Escape doesn't. `occurrence` is the same path the REST API gives.
- **Matching a clicked part:** take the instance's `documentId:elementId:partId` from the assembly definition. Every length of a standard screw shares that key;
  Onshape's name tells them apart. Robot A and B are told apart by the workspace.
- A folder-loaded extension needs Chrome's Developer mode left on.
- **A picked edge's size** is on the page already: `.measurement-item` says "Diameter:7.200mm", in the document's units.
- **Which drawn copy is which instance:** the viewer's own numbers ("36.RryT") say nothing, so a copy is matched by part id and by standing
  where the assembly definition put it, then followed as it moves.
- **Holes:** `bodydetails?partIds=` takes 2-3 s for a part with 100-340 faces; a hole's wall has `orientation` false and a rim at each end.
- **Speed** (a real assembly, 121 parts, 11 pins): turning and still, about the same with pins as without (55 to 60 frames a second).
- **Light or dark:** `document.body.dataset.osTheme`.
- **Trying it against a local site:** Chrome doesn't let Onshape's page reach this computer. Answer the site's address from the test script
  (Playwright `route`), and use a built site: the dev server's page waits for its web socket.

## What the second version taught us (2027-01-01)

- **Moving a Derive to another version:** `POST /elements/d/../w/../e/../updatereferences` with the old and new document, version and tab. On a copy
  of a real system all parts, names and materials stayed and its assembly followed, in 1 to 7 s. **Every part gets another inner id**, so what we keep
  by part key follows at the next BOM update (`rekeySteps.ts`, `rekeyComments.ts`). Changing the version inside the Derive's feature instead
  lost 26 of 33 parts: never do that. `latestdocumentreferences` does nothing.
- **A Derive in the same document** follows its tab by itself (`e<eid>::m<mv>`); one from another document stands on a version.
- **Changes through the REST API aren't in Ctrl+Z**, so every button that makes one has its own Put back.
- **Picking from code:** Onshape's own selection class, found by what's written in its module (`suppressInteriorHighlight`,
  `createOccurrenceSelection(`). An edge picked this way highlights and is measured, but doesn't say what it is: `select` remembers what it was asked for.
- **Camera:** `getPrimaryViewController().animateToCustomView(camera, ms, null)`. `viewer.animateTo` takes a frame, not a camera.
- **A drawn part's middle:** `getCenter()` is in the tab's own frame, in an assembly too (no need to move it by the copy's place).
- **Depth of the view:** the camera's projection is only as deep as the open tab's own parts (about 9 cm in a tab with one disc), so our drawing takes its x and y from it and a depth of its own (`deepEnough`).
- **Drawing over the model:** our own WebGL canvas right after `#canvas`, drawn with Onshape's camera matrices in the same frame it draws.
  Its depth can't be read, so what should hide ours is drawn by us first, unseen (`mask`).
- **A picture:** draw and read the canvas in one go; waiting a frame never ends while the browser window is covered.
- **A second Derive of the same tab at the same version** in one Part Studio fails, and its parts are gone. Add the parts to the one that's there.
- **Changes need Onshape's own page:** the same request from any other page gets 401, signed in or not.
- **Moving an instance:** `occurrencetransforms` with `isRelative: false` and the identity does nothing, so send the way back from where it is, relative. What's
  grouped with it comes along. The API ignores "fixed".
- **Mates after an instance takes another version:** they hold while the edge still exists, a changed size included; a rounded-off edge or a lost part breaks them.
- **The assembly's definition** includes hidden parts (`occurrences[].hidden`); the 3D model leaves them out on purpose.

## Solid systems (2027-01-02)

Onshape's own "Edit in context", pressed by code (`AROUND_DO` in `onshape.js`, steps in `src/lib/panel/solidRun.ts`). All tried on the test document.

- **Starting a context** works only from the assembly's tab: `StateService.goToElement(eid)`, then `assemblyTreeController.editInContext(node)` of the assembly dialog
  controller; Onshape goes back to the Part Studio itself. Sent from the Part Studio's own connection it's refused. 15 to 25 s the first time with all the steps.
- **The open document's controller** is in the module with `static getOpenDocumentController(`, message classes in the one with `return"ui.GBTUiAddFeatureCall"`.
- **Onshape drops a context no feature uses.** So a mate connector that names one part of a neighbour is added, suppressed: it draws nothing and can't fail. It goes in one
  message, `ui.GBTUiAddFeatureCall` with `inContextEntitiesToAdd`, then `ui.GBTUiCommit`; the export alone is refused. Onshape numbers its name ("Systems around 1"). It keeps the context even when
  the very part it names is taken out.
- **Which context is on is written in the document**, so hiding is for everyone in the tab. It comes on by itself when the tab is opened.
- **Update:** `referenceListController.updateAssemblyReferences(null, [model])` after the assembly changed; the parts come about 5 s later.
- **A member's feature on a neighbour's edge:** stays good when the context is deleted, turns red when only that neighbour is taken out and the context is updated.
- **How strong it's drawn:** `getIsolatedOccurrenceManager().setContextOpacityMultiplier(v)`, up to the slider's own `sliderMax`; on this screen only.
- **Weight** (a laptop's built-in graphics, one picture): alone 2 ms, about 250 parts 74 ms, a whole robot of 1,000 about 280 ms. Hence `MANY_PARTS`.
- **Not in an assembly:** Onshape has no context there, so the drawn neighbours stay.
