import "server-only";
import { cookies } from "next/headers";
import { ROBOT_COOKIE } from "@/components/shell/mode";
import { listShellRobots } from "@/lib/data/shell";

// The robot "Open this page" goes to: the last one the member worked on, as on Home. The robots
// come from the shell's cached read, so this costs no extra database read.
export async function currentRobotId() {
  const [robots, jar] = await Promise.all([listShellRobots(), cookies()]);
  const last = jar.get(ROBOT_COOKIE)?.value;
  return (robots.find((r) => r.id === last) ?? robots.find((r) => r.folder !== "old"))?.id ?? null;
}
