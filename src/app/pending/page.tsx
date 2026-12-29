import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/SignOutButton";
import { db, schema } from "@/db";
import { getMember, getUser } from "@/lib/auth";
import { Notice } from "@/components/ui/Notice";
import { LangSwitch } from "@/components/shell/LangSwitch";
import { askToJoin } from "./actions";
import { Waiting } from "./Waiting";

export default async function PendingPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const user = await getUser();
  if (!user) redirect("/login");
  if (await getMember()) redirect("/");
  const { invite } = await searchParams;

  const [request] = await db
    .select()
    .from(schema.joinRequests)
    .where(eq(schema.joinRequests.userId, user.id))
    .limit(1);
  const denied = request?.status === "denied";
  // Signed in but with nothing for an admin to approve: a member who was removed.
  const none = !request;

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink p-4">
      <div className="panel w-full max-w-md p-8">
        <h1 className="text-xl font-semibold text-fg">
          {denied ? "Request declined" : none ? "Not on the team" : "Waiting for approval"}
        </h1>
        {invite === "invalid" && (
          <Notice tone="warning" className="mt-3">
            That invite link has expired or was already used.
          </Notice>
        )}
        <p className="mt-3 text-sm text-fg-2">
          {denied
            ? "An admin declined your request to join. Ask a team admin for an invite link."
            : none
              ? `You're signed in as ${user.email}. You aren't a member of OrbitParts. Ask to join and an admin can let you in, or open an invite link from a team admin.`
              : `You're signed in as ${user.email}. An admin needs to approve your request, or you can open an invite link from a team admin.`}
        </p>
        {none && (
          <form action={askToJoin} className="mt-4">
            <button className="btn-primary">Ask to join</button>
          </form>
        )}
        {!denied && !none && (
          <>
            <Waiting />
            <p className="mt-2 text-sm text-muted">This page opens OrbitParts by itself once you&apos;re approved.</p>
            <h2 className="mt-6 text-sm font-semibold text-fg">What&apos;s inside</h2>
            <ul className="mt-2 list-disc space-y-1 ps-5 text-sm text-fg-2">
              <li>Shop Fab: the parts to make, machine by machine.</li>
              <li>BOM and CAD: every part of the robot, and the whole robot in 3D.</li>
              <li>Inventory: everything on our shelves and where it is.</li>
            </ul>
          </>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <SignOutButton className="text-sm text-muted hover:text-fg" />
          <LangSwitch />
        </div>
      </div>
    </main>
  );
}
