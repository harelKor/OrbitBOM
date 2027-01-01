import Link from "next/link";
import { getMember } from "@/lib/auth";
import { loadRobotNow, loadWholeRobot, robotAt } from "@/lib/data/wholeRobot";
import { hasCapability } from "@/lib/mode";
import { robotClosed } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";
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
  const say = (body: React.ReactNode) => <div className="space-y-4 p-4 text-sm">{body}</div>;
  const member = await getMember();
  if (!member) return say(<PanelSignIn />);
  const back = (
    <Link href={`/onshape/panel?${query}`} className="text-xs text-accent">
      ← Back
    </Link>
  );
  if (!isUuid(robotId) || !ref || !(await robotAt(ref, robotId)))
    return say(
      <>
        {back}
        <p className="text-muted">This opens on the robot&apos;s own assembly. Is this one it? Link it to the robot first, on the first page.</p>
      </>,
    );
  if (await robotClosed(robotId)) return say(<>{back}<p className="text-muted">This project isn&apos;t open to you. Ask an admin on the website.</p></>);
  const [robot, now, can] = await Promise.all([loadWholeRobot(robotId), loadRobotNow(robotId), member.isAdmin || hasCapability("sync").then(async (x) => x || (await hasCapability("shape")))]);
  if (!robot) return say(back);
  return <RobotPage query={query} tab={`${ref.did}/${ref.wvmid}/${ref.eid}`} robot={robot} now={now} can={can} />;
}
