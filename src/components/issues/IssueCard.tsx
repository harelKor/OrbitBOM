"use client";

import { statusText } from "@/config/statuses";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { memo } from "react";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import type { IssueView } from "@/lib/data/issues";
import { ABOUT_LABEL } from "@/lib/issues/rules";
import { StatePill } from "./StatePill";

// One issue in the list: what broke, what happened, who has it. A tap opens its window.
export const IssueCard = memo(function IssueCard({ issue, onOpen }: { issue: IssueView; onOpen: (id: string) => void }) {
  const picture = issue.photos[0] ?? issue.thumbUrl;
  return (
    <button type="button" data-issue={issue.id} onClick={() => onOpen(issue.id)} className="card-interactive flex w-full items-stretch gap-3 p-3 text-left active:scale-[0.98]">
      <span className="thumb-well flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg">
        {picture ? (
          // eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links
          <img src={picture} alt="" loading="lazy" className={`h-full w-full ${issue.photos[0] ? "object-cover" : "object-contain p-1"}`} />
        ) : (
          <Icon name={issue.about === "wiring" ? "bolt" : "alert"} className="h-7 w-7 text-subtle" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <StatePill issue={issue} />
          {issue.timesBroke > 1 && <span className="text-xs font-semibold text-bad">{`Broke ${issue.timesBroke} times`}</span>}
        </span>
        <IssueTitle issue={issue} className="truncate text-sm font-semibold text-fg" />
        {issue.what && (
          <span dir="auto" translate="no" className="line-clamp-2 text-sm text-fg-2">
            {issue.what}
          </span>
        )}
        <span className="mt-auto flex flex-wrap items-center gap-x-2 text-xs text-muted">
          {issue.owner ? <span translate="no" className="inline-flex items-center gap-1"><Avatar name={issue.owner.name} size={18} />{issue.owner.name}</span> : issue.state !== "closed" && <Badge tone="warn">Nobody has it</Badge>}
          <LocalTime at={issue.happenedAt} style="day" />
          {issue.copy && !issue.copy.in && <span>{statusText(issue.copy.status)}</span>}
        </span>
      </span>
    </button>
  );
});

// What it's about: its part or its system, else Wiring / Whole robot.
export function IssueTitle({ issue, className = "" }: { issue: Pick<IssueView, "about" | "partName" | "systemName">; className?: string }) {
  const about = issue.about === "part" ? null : ABOUT_LABEL[issue.about];
  return (
    <span className={className}>
      {issue.about === "part" ? (
        <span translate="no">{issue.partName}</span>
      ) : (
        <>
          {about}
          {issue.systemName && (
            <>
              {": "}
              <span translate="no">{issue.systemName}</span>
            </>
          )}
        </>
      )}
    </span>
  );
}
