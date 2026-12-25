import { notFound } from "next/navigation";
import { CadWork } from "@/components/cad/CadWork";
import { listComments } from "@/lib/data/cadReview";
import { listInventoryNames } from "@/lib/data/inventory";
import { listRobotParts } from "@/lib/data/parts";
import { listShellRobots } from "@/lib/data/shell";
import { getMode } from "@/lib/mode";
import { requireProjectMember } from "@/lib/projectAccess";
import { canApprove, canTick } from "@/lib/reviews/comments";
import { isUuid } from "@/lib/uuid";

// CAD work (plan/cad-work.md): what the robot's parts still need from the CAD Team, one step at a
// time, and what came back from the shop. Reads the database only, never Onshape.
export default async function CadWorkPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  const [member, mode] = await Promise.all([requireProjectMember(robotId), getMode()]);
  const [robots, parts, comments, inventory] = await Promise.all([listShellRobots(), listRobotParts(robotId), listComments({ robotId }), listInventoryNames()]);
  const robot = robots.find((r) => r.id === robotId);
  if (!robot) notFound();
  return (
    <CadWork
      robotId={robotId}
      robotName={robot.name}
      systems={robot.systems.map((s) => ({ id: s.id, name: s.name, waiting: s.sync.waiting }))}
      parts={parts}
      // Done ones stay on the CAD page.
      comments={comments.filter((c) => c.state !== "done")}
      inventory={inventory}
      me={{ id: member.id, isAdmin: member.isAdmin, isMentor: member.isMentor, systemId: member.systemId }}
      canTick={canTick(mode, member)}
      canApprove={canApprove(mode, member)}
    />
  );
}
