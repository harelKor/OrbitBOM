# How the team sets parts up

Rules with where they came from. Fix a rule that turns out wrong; don't pile exceptions on it.

## Codes

- A made part is `1690-<yy>-<system><group><sub>-<nn><letter>`: 1690-27-311-01A is system 300, group 310,
  sub-group 311, first part, version A. (Harel, 2026-12-19)
- Every part sits in a sub-group: 411-01, not 410-01. (system 400)
- Most groups are one sub-group (411, 431, 441…). Only a big group splits (421 / 422), with
  about 10 parts or more in each. (system 400)
- A group is at least about 8% of the made parts. (system 400)
- Left and right copies are always in the same sub-group, numbered one after the other. (system 400)
- The side plates every mechanism bolts to are the frame: a group with what hangs only on them,
  such as standoffs and crossbars. Usually the first group. (system 400)
- Parts bolted face to face usually belong together (93% of touching area is inside a group). Screws say
  less: 1 in 3 joins two groups. (system 400)
- Bought parts get no code.
- Names are the code alone, no words after it. (Blitzer 400, Cheezy B 700)
- Every made part gets a code, down to 0.5 mm printed washers and spacers. (Cheezy B 700, newer than
  Blitzer 400, where loose spacers were left without one)
- What moves together is one section. A roller or pulley on the shaft another mechanism pivots on belongs
  to the mechanism that pivots, even if it's also driven by its neighbour. (Blitzer 431)
- A gearbox keeps everything bolted to its housing, down to the last gear, shaft and pulley, even
  when that drives another group. (Blitzer 441)
- Two sets of rollers that carry the ball along one path are one group in two sub-groups, not two
  groups. (Blitzer 421 / 422)
- In a section: the big plates or tubes first, then what bolts to them, small spacers last. (Blitzer 411)

## Materials and processes

- Plain base materials for prints ("PLA", not a filament item). (Harel, 2026-11-01)
- Aluminium plates: CNC. Polycarbonate, wood, square tubes: Laser.
- Hex shafts: LATHE from hex stock, never bought. (Harel, 2026-12-21)
- Spacers are printed, in PLA. (Harel, 2026-11-18)
- Don't machine small round plugs from plate: the four 17 mm tube-end plugs sent as 6.7 mm plate, CNC, were
  rejected (Cheezy B 400, 2026-12-22). What they should be isn't settled: ask.
- PLA and PA612: Bambu. Onyx: Markforged. SLS nylon: PCBway, sent out.
- Stock that doesn't match exactly: the nearest thicker plate within 20%, and the reason says
  "Rounded to nearest: 40 mm tube (part is 41.59 mm)".
- Fasteners link only to an item with the same thread, length and head.
