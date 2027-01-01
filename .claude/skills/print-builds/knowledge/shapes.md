# How each kind of part is printed

Starting points. Correct a line when `results.md` proves it wrong, and say the date.

**Belt pulley (HTD, GT2).** Axis up: the belt then pulls along the layers, not across them. Flange on the bed. Teeth: solid area 4 to 6 mm
behind the roots, `arachne`, no supports in the grooves. The hub or hex bore: solid 4 mm around, as the torque goes in there. The web between
can stay at 25%. 0.12 mm layers over the teeth only when the flange above slopes; straight teeth gain nothing from them.
In CAD, a 45 degree chamfer under the top flange needs no supports at all: say so when you see a flat one.

**Gear.** As a pulley, and solid deeper: 1.5 times the tooth's depth behind the roots at least. Helical teeth aren't found by themselves:
a `tube` from a little inside the roots to past the tips.

**Hex or spline bore.** Solid 4 mm around. It bursts outwards, so more walls around it is a good use of `wall_loops`.

**Bearing seat.** Round only when its axis is up. 60% for 3 mm around. No supports inside; a lip above a seat is the exception: look
at the layer under it.

**Screw hole.** 8 walls for 3 mm around when the screw squeezes the part. An insert's hole needs at least 2 mm solid around it.
Lying sideways, small ones print without supports.

**Spacer, standoff.** Axis up when it is squeezed, which is nearly always. Short ones many at a time. Tall and thin: a brim.

**Bracket, L shape.** On its side, so the corner's lines go around the corner. Standing up, it breaks at the corner between two layers.
Solid at the inner corner.

**Plate, cover.** Flat. 25% is plenty; it is mostly top and bottom layers.

**Hook, clip, snap.** Lying down, so it bends along its layers.
