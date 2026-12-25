# What we know about the shop's machines

Read by the fab-times skill. Date each line and say who or what it came from. No member names.

## Facts

- Endmills in the shop: 1/8 in, 3, 4, 5 and 6 mm (`src/config/drawings.ts`). A 3 mm one isn't chosen lightly
  (team notes), so assume the biggest that fits the inner corners, and say so.
- CNC: mostly aluminum plate. Laser: polycarbonate, wood and square tubes.
- Assumed, not confirmed (2026-12-24): one CNC and one laser. The app ends a batch when the next starts on that machine
  (`ONE_OF` in `src/config/fabTimes.ts`); with two machines, take it off that list.

## Not known yet: ask whoever runs the machine

| Machine | Ask |
|---|---|
| CNC | Feed and depth per pass for each aluminum thickness and endmill; minutes to set up a sheet; hours a day it runs |
| Laser | Speed for each material and thickness; minutes to load |
| Lathe | Minutes per set-up; can two people turn at once? |

## Estimates against what happened

| Date | What | Estimated | Rested on | Really took | Why it was off |
|---|---|---|---|---|---|
