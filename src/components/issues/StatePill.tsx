import { stateLabel, type IssueKind, type IssueState } from "@/lib/issues/rules";

const TONE: Record<IssueState, string> = {
  open: "bg-rose-500/15 text-rose-600 dark:text-rose-300",
  on_it: "bg-amber-400/20 text-amber-700 dark:text-amber-300",
  fixed: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  closed: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
};

export function StatePill({ issue, className = "" }: { issue: { state: IssueState; kind: IssueKind }; className?: string }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[issue.state]} ${className}`}>{stateLabel(issue)}</span>;
}
