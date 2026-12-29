# How steps are written

Rules with where they came from. Those marked (first draft) are ours, not yet tested on a system the CAD
Team has corrected: change them freely when they turn out wrong.

## Harel's

- No torque values, no Loctite, no print page. (2026-12-25)
- Hebrew and English, both, in every sentence. (2026-12-25)
- Simple, plain words. As easy to understand as possible: the picture says it, the sentence only helps. (2026-12-25)
- A sub-assembly is made because it is built apart, not because of its part numbers. (2026-12-20)

## The order (first draft)

Start from `npm run cad -- order <folder>` (2026-12-29): taken apart outside first, read backwards, it is an order
that can be built, with why. It doesn't know how people work: these rules do. Harel, 2026-12-29: "the most practical
order, the way someone would really build it"; some approved orders didn't make sense (Blitzer 400: rollers in
after the side that shuts them in, the radio on the rear plate early, squaring the frame late, one wheel and its
shaft in two steps).

- What can be finished on the bench is a sub-assembly: gearboxes, rollers with their shaft, bearings
  and pulleys, anything with more than about five steps of its own that goes in as one.
- Then the part everything hangs on, usually a side plate lying flat. The other side plate goes on
  after everything that sits between the two.
- What gets shut in goes in before what shuts it in. Bearings before shafts, shafts before the second plate.
- Belts and chains go on before the shaft end closes.
- Screws of a frame: all in by hand first, tightened in a step of their own once it is square.
- Motors and wires late, where they don't get in the way.
- Square the frame and tighten as soon as the frame is closed, before anything rides on it.
- One job is one step: a wheel and the shaft through it, a roller with its bearings. Don't split what is done
  with the part in one hand.
- The same job on both sides back to back, never with other work between.
- Few turn-overs: everything that goes in from below in one go, then turn it back.
- Screws, nuts and washers with the part they hold, never before it.

## A step (first draft)

- One thing done, one to three pictures. Two to six parts; the same thing four times is one step.
- The title says the result: "Bearings into the plate", not "Step 3" or "Assembly of bearings".
- The two sides of the robot: write one in full. The second is one step, "Same on the other side", unless it is mirrored
  in a way that can go wrong: then show that.
- A check line only when there is something to feel, turn or measure.
- Watch out only for the one costly mistake easy to make here; Why now only when a builder would wonder why this
  comes now. Neither on every step: shown everywhere, they're read nowhere.

## A picture (first draft)

- One action and one short sentence, up to about ten words, that starts with the verb.
- Keep looking from the same side. Turn only when the part can't be seen, and then mark that picture `"turn": true`:
  the film swings round and says "Turn it over".
- First where it goes (wide enough to know the place), then a close or cut picture of how it sits.
- Labels only on what can be done wrong: which side, which hole, flush or not. One to three.
- A screw that goes in where you can't see it: `clear` the part in front, don't hide it.

## The Hebrew (first draft)

- Speak to several people: הכניסו, הבריגו, לחצו. Short, the way the shop talks, English names of
  parts and tools as the team says them.

## Traps when drafting (from a shooter, 2026-12-26)

- Look at every screw behind a flywheel, big pulley or guard: what holds it in goes on after that screw.
- A tube that sits in pockets of both side plates goes in before the second plate, even if its screws come later.
- A toothed plate goes on before the small gear and the pulley outside it.
- The checker calls threads, hex fits and belts "shut-in". Check again with the belts left out; what is left that isn't
  a thread or a tight fit is a real mistake in the order.
- Which way a button head points: trust the picture, not the checker (it can have it backwards).
- Only a step's own parts can slide in. What is built on the bench and goes in whole is a sub-assembly.
- A part shows from the first picture it slides in. On a bench picture slide the main part in too (`by` 1), or it is missing.
