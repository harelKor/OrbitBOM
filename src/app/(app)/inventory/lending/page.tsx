import Link from "next/link";
import { LendingView } from "@/components/inventory/lending/LendingView";
import { requireMember } from "@/lib/auth";
import { lendingPage } from "@/lib/data/lending";
import { lendProjects } from "@/lib/projectAccess";
import { isUuid } from "@/lib/uuid";

export const metadata = { title: "Lent items · OrbitParts" };

// Inventory → Lending: parts lent to other teams (Harel, 2026-12-04). `?open=<lend>` opens that
// lend (an item's "lent" tag, a lend just made).
export default async function LendingPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  await requireMember();
  const [{ open }, data, projects] = await Promise.all([searchParams, lendingPage(), lendProjects()]);
  return (
    <div className="space-y-4">
      <div>
        <nav aria-label="Route" className="flex flex-wrap items-center gap-1 text-xs font-semibold tracking-wide text-subtle uppercase">
          <Link href="/inventory" className="press inline-flex items-center rounded px-1 hover:text-accent active:scale-[0.98] pointer-coarse:min-h-9">
            Inventory
          </Link>
          <span>/</span>
        </nav>
        <h1 className="display text-3xl text-accent max-sm:pr-12">Lent items</h1>
      </div>
      <LendingView lends={data.lends} members={data.members} projects={projects} openId={open && isUuid(open) ? open : null} />
    </div>
  );
}
