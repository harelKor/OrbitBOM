import { getMember } from "@/lib/auth";
import { canMoveSystems, loadRobotNow, loadWholeRobot, robotAt } from "@/lib/data/wholeRobot";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";
import { Said } from "../Head";
import { PanelSignIn } from "../PanelSignIn";
import { panelPlace } from "../place";
import { RobotPage } from "./RobotPage";

export const metadata = { title: "Systems · OrbitParts" };

// The whole robot from inside Onshape (Harel, 2027-01-01, plan/onshape-extension.md): which systems its assembly holds,
// at which version, with Insert and Update. This page reads only our database; the assembly is read and changed through
// the member's own Onshape page.
export default async function PanelRobotPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  const { ref, query } = panelPlace(params);
  const robotId = params.robotId ?? "";
  const say = (body: React.ReactNode) => (
    <Said title="Systems" query={query}>
      {body}
    </Said>
  );
  const member = await getMember();
  if (!member) return say(<PanelSignIn />);
  if (!isUuid(robotId) || !ref || !(await robotAt(ref, robotId))) return say("This opens on the robot's own assembly. If this is it, link it to the robot on the first page.");
  if (await robotClosed(robotId)) return say("This project isn't open to you. Ask an admin on the website.");
  const [robot, now, can] = await Promise.all([loadWholeRobot(robotId), loadRobotNow(robotId), canMoveSystems(member)]);
  if (!robot) return say("That robot is gone.");
  return <RobotPage query={query} tab={`${ref.did}/${ref.wvmid}/${ref.eid}`} robot={robot} now={now} can={can} />;
}
