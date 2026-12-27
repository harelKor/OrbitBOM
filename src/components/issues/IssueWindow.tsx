"use client";

import { statusText } from "@/config/statuses";
import Link from "next/link";
import { useCallback, useEffect, useState, useTransition } from "react";
import { backIssue, changeIssueFix, copyIssueToOther, finishIssue, fixIssue, giveIssue, removeIssue, strongerIssue, type issueDetails, type IssueResult } from "@/app/(app)/robots/[robotId]/issues/actions";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { Notice } from "@/components/ui/Notice";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import type { IssueView } from "@/lib/data/issues";
import type { MemberOption } from "@/lib/data/lends";
import { canCloseIssue, canDeleteIssue, canWorkIssue, causeLabel, changeLabel, DURING, type IssueWho } from "@/lib/issues/rules";
import { read } from "@/lib/reads";
import { statusOf } from "@/lib/reviews/status";
import { safeAction } from "@/lib/safeAction";
import { CloseForm } from "./CloseForm";
import { FixChoice } from "./FixChoice";
import { IssueTitle } from "./IssueCard";
import { StatePill } from "./StatePill";

type Details = NonNullable<Awaited<ReturnType<typeof issueDetails>>>;
const FIX_LABEL = { spare: "A spare went in", shelf: "One from the shelf went in", make: "A new one is on its way", repair: "This one is repaired" } as const;

// One issue: what happened, whose job it is, what goes in the part's place, then why it broke. Its
// next step is the big button.
export function IssueWindow({ issue, owners, who, onClose }: { issue: IssueView; owners: MemberOption[]; who: IssueWho; onClose: () => void }) {
  const [details, setDetails] = useState<Details | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const load = useCallback(() => {
    read("issueDetails", issue.id).then(setDetails, () => setError("Couldn't load everything. Check the connection."));
  }, [issue.id]);
  useEffect(load, [load, issue.state, issue.fix]);

  const run = (work: () => Promise<IssueResult>, done?: (r: IssueResult) => void) =>
    start(async () => {
      setError(null);
      const r = await safeAction(work);
      if (r.error) return setError(r.error);
      load();
      done?.(r);
    });

  const work = canWorkIssue(who);
  const closer = canCloseIssue(who);
  const active = issue.state === "open" || issue.state === "on_it";
  const waiting = issue.fix === "make" && !!issue.copy && !issue.copy.in;
  const during = DURING.find((d) => d.key === issue.during)?.label;
  const place = [issue.event, issue.match].filter(Boolean).join(", ");

  const share = async () => {
    const url = `${location.origin}/robots/${issue.robotId}/issues?open=${issue.id}`;
    const text = [issue.partName ?? issue.systemName ?? issue.robotName, issue.what].filter(Boolean).join(": ");
    try {
      if (navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(`${text}\n${url}`);
        toast("Copied.");
      }
    } catch {
      // Closed without sending.
    }
  };
  const remove = async () => {
    if (!(await askConfirm({ title: "Delete this issue?", body: "What it took goes back. It stays in Settings → Recently deleted for 30 days.", confirm: "Delete", danger: true }))) return;
    run(() => removeIssue(issue.id), onClose);
  };

  return (
    <Dialog
      open
      onClose={onClose}
      sheet
      compact
      title={<IssueTitle issue={issue} />}
      actions={
        <button type="button" className="btn h-9 gap-1.5 text-xs active:scale-[0.98]" onClick={share}>
          <Icon name="link" className="h-3.5 w-3.5" />
          Share
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <StatePill issue={issue} />
          <LocalTime at={issue.happenedAt} />
          {issue.reportedByName && <span translate="no">{issue.reportedByName}</span>}
          {during && <span>{during}</span>}
          {place && (
            <span dir="auto" translate="no">
              {place}
            </span>
          )}
        </div>
        {issue.from && (
          <Link href={`/robots/${issue.from.robotId}/issues?open=${issue.from.id}`} className="inline-flex min-h-9 items-center text-sm font-semibold text-accent underline-offset-2 hover:underline">
            {`From ${issue.from.robot}`}
          </Link>
        )}
        {issue.photos.length > 0 && (
          <div className="flex gap-2 overflow-x-auto" data-no-swipe>
            {issue.photos.map((url) => (
              <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
                <img src={url} alt="" className="h-40 rounded-lg object-cover sm:h-52" />
              </a>
            ))}
          </div>
        )}
        {issue.what && (
          <p dir="auto" translate="no" className="text-base whitespace-pre-wrap text-fg">
            {issue.what}
          </p>
        )}
        {issue.quantity > 1 && <p className="text-sm text-fg-2">{`${issue.quantity} copies broke`}</p>}
        {issue.partId && (
          <button type="button" className="btn min-h-10 gap-1.5 active:scale-[0.98]" onClick={() => void openPartWindow(issue.partId!)}>
            <Icon name="cube" className="h-4 w-4" />
            Open the part
          </button>
        )}

        {details && details.before.length > 0 && (
          <div className="rounded-lg border border-amber-400/60 bg-amber-400/10 px-3 py-2 text-sm">
            <h3 className="font-semibold">Broke before</h3>
            <ul>
              {details.before.map((b) => (
                <li key={b.id}>
                  <Link href={`/robots/${b.robotId}/issues?open=${b.id}`} className="flex min-h-9 items-center gap-2 text-fg-2 hover:text-fg">
                    <LocalTime at={b.happenedAt} style="day" />
                    <span translate="no">{b.robot}</span>
                    <span dir="auto" translate="no" className="min-w-0 flex-1 truncate">
                      {b.what}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Whose job it is. */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-muted">Whose job</span>
          {work && active ? (
            <>
              <select
                className="input min-h-10 min-w-0 flex-1"
                aria-label="Whose job"
                disabled={busy}
                value={issue.owner?.id ?? ""}
                onChange={(e) => run(() => giveIssue(issue.id, e.target.value || null))}
              >
                <option value="">
                  Nobody yet
                </option>
                {issue.owner && !owners.some((o) => o.id === issue.owner!.id) && <option value={issue.owner.id} translate="no">{issue.owner.name}</option>}
                {owners.map((o) => (
                  <option key={o.id} translate="no" value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
              {issue.owner?.id !== who.memberId && (
                <button type="button" disabled={busy} className="btn min-h-10 active:scale-[0.98]" onClick={() => run(() => giveIssue(issue.id, who.memberId))}>
                  I&apos;ll do it
                </button>
              )}
            </>
          ) : issue.owner ? (
            <span translate="no" className="text-sm font-semibold">
              {issue.owner.name}
            </span>
          ) : (
            <span className="text-sm">Nobody yet</span>
          )}
        </div>

        {/* What went in its place. */}
        {issue.about === "part" && issue.kind === "broke" && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold text-fg-2">What goes in its place</h3>
            {active && work && details?.inPlace ? (
              <FixChoice place={details.inPlace} n={issue.quantity} value={issue.fix} disabled={busy} onPick={(fix) => run(() => changeIssueFix(issue.id, fix))} />
            ) : (
              <p className="text-sm text-fg-2">{issue.copy?.in ? "The new one is in the robot" : issue.fix ? FIX_LABEL[issue.fix] : "Not chosen"}</p>
            )}
            {waiting && (
              <button type="button" className="btn min-h-10 gap-2 active:scale-[0.98]" onClick={() => void openPartWindow(issue.copy!.id)}>
                <span>The new one:</span> <span>{statusText(issue.copy!.status)}</span>
              </button>
            )}
          </div>
        )}

        {issue.state === "closed" && (
          <dl className="space-y-2 rounded-xl border border-line-strong bg-raised/40 p-3 text-sm">
            {issue.kind === "broke" && (
              <div>
                <dt className="font-semibold">Why it broke</dt>
                <dd>{causeLabel(issue.causeKind)}</dd>
                {issue.cause && (
                  <dd dir="auto" translate="no" className="whitespace-pre-wrap text-fg-2">
                    {issue.cause}
                  </dd>
                )}
              </div>
            )}
            <div>
              <dt className="font-semibold">What we change</dt>
              {issue.change !== "other" && <dd>{changeLabel(issue.change)}</dd>}
              {issue.lesson && (
                <dd dir="auto" translate="no" className="whitespace-pre-wrap text-fg-2">
                  {issue.lesson}
                </dd>
              )}
            </div>
          </dl>
        )}

        {issue.comment && (
          <Link
            href={`/robots/${issue.robotId}/cad-review${issue.comment.systemId ? `?system=${issue.comment.systemId}` : ""}`}
            className="flex min-h-10 items-center gap-2 text-sm font-semibold text-accent underline-offset-2 hover:underline"
          >
            <span>Make it stronger: CAD comment</span>
            <span>{statusOf(issue.comment.state).label}</span>
          </Link>
        )}

        {error && <Notice tone="error">{error}</Notice>}

        {active && work && (
          <button
            type="button"
            disabled={busy || (waiting && !issue.copy!.done)}
            onClick={() => run(() => fixIssue(issue.id), () => toast(closer ? "Fixed. Now say why." : "Fixed."))}
            className="btn-primary min-h-12 w-full justify-center text-base active:scale-[0.98]"
          >
            {waiting ? (issue.copy!.done ? "It's in the robot" : "Waiting for the new one") : issue.kind === "change" ? "Changed" : "Fixed"}
          </button>
        )}
        {issue.state === "fixed" && (closer ? <CloseForm kind={issue.kind} busy={busy} onClose={(c) => run(() => finishIssue(issue.id, c), () => toast("Closed."))} /> : <p className="text-sm text-muted">The CAD Team or a mentor says why and closes it.</p>)}

        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {(work || closer) && !issue.comment && issue.kind === "broke" && (
            <button type="button" disabled={busy} className="btn min-h-10 active:scale-[0.98]" onClick={() => run(() => strongerIssue(issue.id), () => toast("CAD comment added."))}>
              Make it stronger
            </button>
          )}
          {work && details?.other && !issue.from && (
            <button type="button" disabled={busy} className="btn min-h-10 active:scale-[0.98]" onClick={() => run(() => copyIssueToOther(issue.id), () => toast("Added there too."))}>
              {`Fix on ${details.other.label} too`}
            </button>
          )}
          {details?.onOther && (
            <Link href={`/robots/${details.onOther.robotId}/issues?open=${details.onOther.id}`} className="btn min-h-10 active:scale-[0.98]">
              See it on the other robot
            </Link>
          )}
          {((issue.state === "fixed" && (work || closer)) || (issue.state === "closed" && closer)) && (
            <button type="button" disabled={busy} className="btn min-h-10 active:scale-[0.98]" onClick={() => run(() => backIssue(issue.id))}>
              {issue.state === "fixed" ? "Not fixed" : "Open it again"}
            </button>
          )}
          {canDeleteIssue(who, issue) && (
            <button type="button" disabled={busy} className="btn-danger ml-auto min-h-10 active:scale-[0.98]" onClick={remove}>
              Delete
            </button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
