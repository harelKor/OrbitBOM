import { inRobotOf } from "@/lib/assembly/inRobot";

// Robot A's spares on hand (audit 2026-12-20 §2.5; Harel, 2026-12-21: a spare can be made again
// once used). A part's spare copies (parts with `spare_of` = it) hold its spares, made or on their
// way; a copy's pieces counted into the robot are used. What's missing against `spare_qty` is
// offered as "Fabricate N more", so a used spare, or more spares needed, is topped up.

type Copy = { quantity: number; inRobot: number | null };

// The spare pieces not used yet, over all of a part's copies.
export const unusedSpares = (copies: readonly Copy[]) => copies.reduce((n, c) => n + Math.max(c.quantity - inRobotOf(c), 0), 0);

// How many spares to fabricate now: what the part needs less what it has.
export const sparesShort = (spareQty: number, copies: readonly Copy[]) => Math.max(spareQty - unusedSpares(copies), 0);
