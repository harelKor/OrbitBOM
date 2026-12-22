# Choosing a material by the strength needed

The CAD shows where force goes; it never says how much. So: find the path, estimate the force,
check the weakest place, choose, and say what you assumed. This is a suggestion for a mentor to
check, not a certificate. If a failure could hurt someone (climbers, springs, anything overhead), always say
"mentor should check".

## 1. Find the load path

From the pictures, `parts.txt` and `part <n>`: a bore with a bearing or shaft takes the shaft's force; a
gear or pulley beside it says how much; screws and tapped holes are where force leaves; a part on
a moving body carries everything further out on that body; the outermost parts take the hits.

## 2. Estimate the force

Starting figures, all worst case. Replace them when Harel knows better.

| Source | Force |
|---|---|
| Belt, chain or gear on a shaft | about 2 x torque / pitch radius for a belt or chain, 1.1 x for a gear |
| Motor torque | stall torque x ratio, or what its current limit allows. Look the motor up; don't use memory |
| Robot falls or drives into a wall | robot weight (about 600 N with bumpers and battery) x 3, shared by what touches |
| Climber | robot weight x 2 on the parts that hold it |
| Arm out at length L | (its weight + the game piece) x 3 for the sudden stop, x L is the bending moment |
| A person grabs or leans on it | 300 N, anywhere outside |

## 3. Check the weakest place

`part` gives the weakest cuts across the part: area A (mm2) and bending modulus Z (mm3).

- Pull: stress = F / A. Bending: stress = F x distance from the load to the cut (mm) / Z. Both in MPa.
  Take the cut the load really crosses, which isn't always the weakest listed.
- Bearing or screw pulling through a hole edge: F / (2 x thickness x edge distance).
- Plate loaded in its own plane: `stress <n> --held … --load hole:newtons:degrees`. Loaded sideways:
  use the bending sum; plates are weak that way.
- Safety = strength / stress. Want 2 for steady loads we know, 3 for hits or a guess, 4 across print layers.

| Material | Strength to use (MPa) | Good for | Bad for |
|---|---|---|---|
| 6061-T6 | 276 | plates, tubes, bearing holders, gear loads | |
| 7075-T6 | 503 | shafts, thin highly loaded parts | cost |
| Polycarbonate | 62 | anything that takes hits: it bends and comes back | stiff parts, threadlocker cracks it |
| Onyx | 40 | brackets, stiff prints near motors | thin snags across layers |
| SLS nylon | 45 | complex shapes loaded from many directions: nearly as strong every way | waiting: it's sent out |
| PA612 | 45 | hits, gears, pulleys, wear | stiffness; keep it dry |
| PLA | 45 | light loads, spacers, prototypes, jigs | heat (soft at 55 C), steady load, hits, bearings |

- Printed parts (not SLS): **halve it across the layers**, and use about 60% of the area for High infill, 35% for Low.
  The solid sums from `part` don't know about infill.
- Which way it's printed decides: say how it should lie so the main force runs along the layers.
- `part` also shows thin walls (under 1.2 mm is under three lines) and sideways holes.

## 4. Choose

Go up this list only as far as the sums need: PLA Low, PLA High, PA612, Onyx, SLS, then
machined aluminium. Overrides:

- Holds a bearing, shaft or motor under load: not PLA. It creeps and the bore goes loose.
- Takes hits: tough (PA612, SLS, polycarbonate), not stiff.
- Near a motor or in the sun: not PLA.
- Flat, up to 13 mm thick and loaded: cut a plate instead of printing.
- Fails in every plastic: aluminium, or a thicker section. Say what thickness passes.

The app has one name for a print material; infill comes from the Onshape material
("PLA High"). When the infill matters, put it in the reason.

## What broke, and what held

Add a line each time: part, material, what happened, what replaced it.
