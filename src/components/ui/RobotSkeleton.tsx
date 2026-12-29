"use client";

import { usePathname } from "next/navigation";
import { PageSkeleton } from "./PageSkeleton";

// Another robot's page on its way. The CAD page keeps its own frame, as Robot A | Robot B there is a switch
// and not another page (Harel, 2026-12-29): the panel, the 3D view and the comments where they were.
export function RobotSkeleton() {
  if (!usePathname().endsWith("/cad-review")) return <PageSkeleton />;
  return (
    <div className="-m-4 flex h-[calc(100dvh-var(--topbar-h,2.75rem))] md:-m-6" aria-busy="true" aria-label="Loading">
      <div className="w-80 shrink-0 space-y-4 border-r border-line bg-surface p-4 max-lg:hidden">
        <div className="skeleton h-9 w-40" />
        <div className="skeleton h-12 w-full" />
        <div className="skeleton h-12 w-full" />
        <div className="skeleton h-16 w-full" />
      </div>
      <div className="flex min-w-0 flex-1 items-center justify-center bg-surface p-6 text-center text-sm text-muted">Loading the 3D view…</div>
      <div className="w-72 shrink-0 border-l border-line bg-surface p-3 max-xl:hidden">
        <div className="skeleton h-12 w-full" />
      </div>
    </div>
  );
}
