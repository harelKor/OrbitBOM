import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { IssuesView } from "@/components/issues/IssuesView";
import { issueOwners, seasonIssues } from "@/lib/data/issues";
import { getRobot } from "@/lib/data/robots";
import { hasIssues } from "@/lib/issues/rules";
import { requireProjectMember } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Issues · OrbitParts" };

// What broke on the robot, or should change, as jobs with an owner, and the season's lessons
// (plan/robot-issues.md). Only while the robot is playing (Harel, 2026-12-24): in any other phase the
// address leads to its dashboard, and its issues wait.
export default async function IssuesPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  if (!isUuid(robotId)) notFound();
  const member = await requireProjectMember(robotId);
  const [data, issues, owners] = await Promise.all([getRobot(robotId), seasonIssues(robotId), issueOwners()]);
  if (!data) notFound();
  if (!hasIssues(data.robot)) redirect(`/robots/${robotId}`);
  return (
    <div className="space-y-5">
      <div>
        <Link href={`/robots/${robotId}`} translate="no" className="text-sm text-subtle hover:text-fg">
          {data.robot.name}
        </Link>
        <h1 className="display text-3xl text-accent">Issues</h1>
      </div>
      <IssuesView robotId={robotId} issues={issues} systems={data.systems.map((s) => ({ id: s.id, name: s.name }))} owners={owners} memberId={member.id} isMentor={member.isMentor} />
    </div>
  );
}
