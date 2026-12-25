// Assembly and In Robot (Harel, 2026-12-13). A done part (In Stock) is sent to assembly by a member
// (the system page's Send to assembly, or the part window), and its copies are counted into the
// robot on the Assembly page (its steps and Parts window; parts.in_robot, 0..quantity). Once all of
// them are in, it shows as In Robot: a state on top of In Stock, so every page that reads In Stock
// (the shelf, the COTS page, To Fab's Finished) keeps working. An In Robot part's status can only go
// to Reproduction (a remake) or back to In Stock (taken out); a COTS part's to In Stock or the
// Order List (bought again).

import { COTS_IN_STOCK, COTS_ORDERED } from "@/config/cots";
import { IN_ROBOT, isDone, isInRobot, type StatusInput } from "@/lib/status";

export { IN_ROBOT, isInRobot };
export const IN_ROBOT_COLOR = "#a855f7";

type Counted = Pick<StatusInput, "quantity" | "inRobot">;

// How many copies the robot needs: the quantity (at least one).
export const neededInRobot = (part: Pick<StatusInput, "quantity">) => Math.max(part.quantity, 1);

// How many copies are in the robot, never past the quantity.
export const inRobotOf = (part: Counted) => Math.min(Math.max(part.inRobot ?? 0, 0), neededInRobot(part));

// The statuses an In Robot part may be given (Harel, 2026-12-13).
export const IN_ROBOT_NEXT_MADE: readonly string[] = ["Reproduction", "In Stock"];
export const IN_ROBOT_NEXT_COTS: readonly string[] = [COTS_IN_STOCK, COTS_ORDERED];
export const inRobotNext = (part: Pick<StatusInput, "classification">) => (part.classification === "cots" ? IN_ROBOT_NEXT_COTS : IN_ROBOT_NEXT_MADE);

export const IN_ROBOT_DENIED = "A part in the robot can only go to Reproduction or back to In Stock.";
export const IN_ROBOT_DENIED_COTS = "A part in the robot can only go back to In Stock or to the Order List.";

// Why this status can't be given to a part that is in the robot, or null when it can.
export function inRobotDenied(part: StatusInput, status: string | undefined): string | null {
  if (!status || !isInRobot(part)) return null;
  if (inRobotNext(part).includes(status)) return null;
  return part.classification === "cots" ? IN_ROBOT_DENIED_COTS : IN_ROBOT_DENIED;
}

// Only done parts go to assembly: one still being made or bought isn't there to build with.
export const canSendToAssembly = (part: StatusInput) => isDone(part);
