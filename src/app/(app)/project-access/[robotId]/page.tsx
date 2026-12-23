import { notFound, redirect } from "next/navigation";
import { RequestAccess } from "@/components/shell/RequestAccess";
import { FastLink } from "@/components/ui/FastLink";
import { requireMember } from "@/lib/auth";
import { listMyRobots } from "@/lib/projectAccess";

// Where a link to a project closed to this Build Team member lands (Harel, 2026-12-23). Once it's
// open to them the page goes on to the project.
export default async function ProjectAccessPage({ params }: { params: Promise<{ robotId: string }> }) {
  const { robotId } = await params;
  const [member, robots] = await Promise.all([requireMember(), listMyRobots()]);
  const robot = robots.find((r) => r.id === robotId);
  if (!robot) notFound();
  if (!robot.locked) redirect(`/robots/${robot.id}`);
  const mine = robots.find((r) => r.auto);
  return (
    <div className="panel mx-auto mt-8 max-w-md space-y-4 p-6">
      <h1 translate="no" className="text-xl font-semibold">{robot.name}</h1>
      <RequestAccess robot={{ id: robot.id, requested: robot.requested }} isAdmin={member.isAdmin} />
      {mine && (
        <FastLink href={`/robots/${mine.id}`} className="btn h-10 w-full justify-center active:scale-[0.98]">
          Open <span translate="no">{mine.name}</span>
        </FastLink>
      )}
    </div>
  );
}
