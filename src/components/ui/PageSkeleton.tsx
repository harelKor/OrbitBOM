"use client";

import { usePathname } from "next/navigation";

// Shown while the next page's data loads, so a click responds at once. Shaped like the page that is
// coming (Harel, 2026-12-31): Home's tall cards, a list's rows, or the part card grid.
type Shape = "tiles" | "rows" | "cards";

const ROWS = ["/members", "/settings", "/profile", "/pit", "/ai-logs", "/reviews", "/tutorials", "/project-access", "/cots/order-history", "/inventory/lending"];

export const shapeOf = (path: string): Shape => (path === "/" ? "tiles" : ROWS.some((p) => path === p || path.startsWith(`${p}/`)) ? "rows" : "cards");

export function PageSkeleton() {
  const shape = shapeOf(usePathname() ?? "");
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading">
      <div className="skeleton h-8 w-56" />
      {shape === "tiles" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="overflow-hidden rounded-2xl border border-line">
              <div className="skeleton aspect-[3/4] rounded-none max-sm:aspect-[16/7]" />
              <div className="space-y-2 p-4">
                <div className="skeleton h-5 w-1/2" />
                <div className="skeleton h-4 w-3/4" />
              </div>
            </div>
          ))}
        </div>
      ) : shape === "rows" ? (
        <div className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {Array.from({ length: 7 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 p-3">
              <div className="skeleton h-9 w-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="skeleton h-4 w-2/5" />
                <div className="skeleton h-3 w-3/5" />
              </div>
              <div className="skeleton h-7 w-16 rounded-full" />
            </div>
          ))}
        </div>
      ) : (
        <>
          <div className="flex gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="skeleton h-7 w-20 rounded-full" />
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="overflow-hidden rounded-lg border border-line">
                <div className="skeleton aspect-[4/3] rounded-none" />
                <div className="space-y-2 p-3">
                  <div className="skeleton h-4 w-3/4" />
                  <div className="skeleton h-5 w-24 rounded-full" />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
