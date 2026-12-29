import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { safeNext } from "@/lib/safeNext";
import { SignInButton } from "./SignInButton";
import { Notice } from "@/components/ui/Notice";
import { LangSwitch } from "@/components/shell/LangSwitch";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  if (await getUser()) redirect(safeNext(next));

  return (
    <main className="flex min-h-screen items-center justify-center bg-ink p-4">
      <div className="panel w-full max-w-sm p-8">
        <h1 className="text-2xl font-semibold text-fg">OrbitParts</h1>
        <p className="mt-1 text-sm text-muted">Team 1690 bill of materials and inventory</p>
        <p className="mt-3 text-sm text-fg-2">Every part of our robot: what to make, what to buy, where it is on the shelf and how it goes together.</p>
        {error && (
          <Notice tone="error" className="mt-4">
            Sign-in failed. Please try again.
          </Notice>
        )}
        <div className="mt-6">
          <SignInButton next={safeNext(next)} />
        </div>
        <LangSwitch className="mt-6 flex justify-center" />
        {/* Local development against the local Supabase only (app/auth/dev/route.ts). */}
        {process.env.NODE_ENV !== "production" && process.env.DEV_LOGIN === "1" && (
          <a href={`/auth/dev?next=${encodeURIComponent(safeNext(next))}`} className="mt-3 block text-center text-sm text-muted underline hover:text-fg">
            Dev sign-in (local database)
          </a>
        )}
      </div>
    </main>
  );
}
