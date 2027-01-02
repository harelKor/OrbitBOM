"use client";

import Link from "next/link";
import { Icon } from "@/components/ui/Icon";
import type { ModelKind } from "@/db/schema";
import { useBridge } from "./live/useBridge";
import { pagesOf, type Entry } from "./pages";

// The first page's list of what there is to do here: the strip's Tools, word for word. Updating has its own buttons above.
export function HomeList({ query, owner, robotId, system, model, comments }: { query: string; owner: string; robotId: string; system: boolean; model: ModelKind; comments: number }) {
  const { bridge } = useBridge();
  const { moves, makes, looks } = pagesOf({ full: bridge >= 2, system, model, robot: true });
  const list = [...moves.filter((e) => e.key !== "changes"), ...makes, ...looks];
  const href = (e: Entry) => `/onshape/panel/${e.page}?${query}&${e.key === "robot" ? `robotId=${robotId}` : owner}${model === "basepart" ? "&model=basepart" : ""}`;
  return (
    <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
      {list.map((e) => (
        <li key={e.key}>
          <Link href={href(e)} className="flex min-h-12 items-center gap-3 px-3 py-1.5 hover:bg-raised">
            <Icon name={e.icon} className="h-5 w-5 shrink-0 text-accent" />
            <span className="min-w-0 flex-1">
              <b className="block">{e.label}</b>
              <span className="block truncate text-xs text-muted">{e.sub}</span>
            </span>
            {e.key === "comments" && comments > 0 && <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-warn tabular-nums">{comments} open</span>}
            <Icon name="chevron" className="h-4 w-4 shrink-0 text-subtle" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
