import "server-only";
import { cookies } from "next/headers";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { pickRobot } from "@/components/shell/pickRobot";
import { listMyRobots } from "@/lib/projectAccess";

// The robot "Open this page" goes to: the last one the member worked on, as on Home. The robots
// come from the shell's cached read, so this costs no extra database read.
export async function currentRobotId() {
  const [robots, jar] = await Promise.all([listMyRobots(), cookies()]);
  return pickRobot(robots, jar.get(ROBOT_COOKIE)?.value)?.id ?? null;
}
