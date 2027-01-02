# Solid systems in Onshape (built 2027-01-02)

Harel: "can adding other systems be something more 'solid' rather than just a view? so you can press them and move around..
and it stays fixed rather than treated like a view.. so systems can integrate directly without opening anything else.."

Today Neighbours draws the other systems over Onshape's model: you see them, but can't press an edge, measure or sketch on them.

## The idea

In a **Part Studio**, use Onshape's own "Edit in context": the other systems are real Onshape geometry around your parts, locked in
place. OrbitParts does all the steps, so nothing else is opened by hand.

1. Strip → Neighbours → tick systems → **Solid**.
2. The extension makes one tab in the document, **Around** (an assembly), with this Part Studio and the ticked systems at their last
   Update CAD, all on the robot's origin. Later presses reuse it.
3. It enters the context and lands back in your Part Studio. Press, measure, sketch on or extrude up to any of it; Onshape's slider
   sets how see-through it is.
4. It puts one small mate connector in the Part Studio, held to the surroundings. That makes Onshape keep the context, so the
   tab opens with the systems there.
5. A system with a newer Update CAD is a line on the strip with **Update**. Nothing moves until it's pressed; then what was built on its edges follows.
6. Hide: Onshape's own Done. Remove: our connector and the Around tab go, unless a feature uses a system's edge (it says which).

In a **Final** (any assembly) Onshape has no such thing for a sub-assembly. Real copies there would go into the BOM and appear
twice in the Whole robot, so the Final keeps the drawn view, and **Whole robot** stays the place where systems are real and can be
moved together. Later, if wanted: pressing a drawn neighbour shows its name and part window.

## What was tried (test document, with the copy of 300)

| Question | Answer |
|---|---|
| Press and measure another system's edges from a Part Studio | Yes |
| Start it by code, landing back in the Part Studio | Yes: about 12 s the first time, 4 s after |
| Does it stay | Not by itself: gone after a reload. Once one feature holds on to it, yes: a new window opened with it there |
| The other system moved | Onshape marks the context as old; the feature stays as it was |
| Update by code | 1.4 s, the feature still good |
| Can it be shifted by mistake | No, it's only changed in the Around tab |
| Edit in context on a sub-assembly | No |
| The team's Onshape calls | None: the member's own page does it |

How (for `extension/NOTES.md`): `assemblyTreeController.editInContext(node)` in the Around tab; stored contexts in the Part Studio's
`referenceListController`: `references.getModels()` (`outOfDate`), `selectEditInContext(model)`, `updateAssemblyReferences(null, [model])`.

## The last four tries (2027-01-02)

- **Several real systems at once:** works. Two (about 250 parts) turn smoothly enough, all six (about 1,000) are slow on a laptop, as in an ordinary assembly. So few are ticked, and past 400 parts the window says so.
- **Another member:** what's on is written in the document, so it's on for them too. Tried with one account only.
- **What the connector holds:** one part of a neighbour, suppressed. Never red, and the context stays even when that part's system is taken out.
- **Different systems ticked by two members:** one set per tab, for everyone in it. The last one to press Change decides.

## What was built

Neighbours has See-through | Solid in a Part Studio. Solid: ticks with one button (Make them solid / Change / Update), strength, Remove all; the strip's line says how many are solid, what has newer
CAD, Hide. Hide is OrbitParts' own or Onshape's Done. The tab is "Systems around <tab's name>", one per Part Studio. Code: `src/lib/panel/solid.ts` (pure), `solidRun.ts`, `live/neighbours/useSolid.ts`, `Solid.tsx`;
the extension's side and how each inside name was found: `extension/NOTES.md`. Needs extension 2.2.0 (bridge 4); an older copy shows no Solid.
Tried in Onshape on the test document: on, add, update, hide, show, remove, opened anew, a feature that uses them.

## Costs

- One more tab, Around, in each document that uses it. The BOM never reads it.
- A feature drawn on a neighbour's edge depends on that system. That is the point, but it then needs Update like a derive does.
- Needs a new copy of the extension (the folder in Chrome), as the steps use Onshape's inside names.
