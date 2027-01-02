import { Badge } from "@/components/ui/Badge";
import type { JobKind, PartJobs } from "@/lib/drawing/jobs";

// What a part in Post Processing is waiting for, as its drawing says it (Harel, 2027-01-01). Two at most over a
// picture, like every card's tags.
export const JOB_KINDS: JobKind[] = ["tap", "sink", "fit"];
export const JOB_LABEL: Record<JobKind, string> = { tap: "Tapping", sink: "Countersink", fit: "Fits" };

export function JobTags({ jobs }: { jobs?: PartJobs }) {
  const kinds = JOB_KINDS.filter((k) => jobs?.jobs.some((j) => j.kind === k)).slice(0, 2);
  const screw = jobs?.jobs.map((j) => j.kind === "tap" && /\bM\d+(\.\d+)?\b/.exec(j.text)?.[0]).find(Boolean);
  if (!kinds.length) return null;
  // Under the drawing button: beside it they pushed it under the big check on a phone.
  return (
    <div className="absolute top-full left-0 mt-1 flex w-max gap-1">
      {kinds.map((k) => (
        <Badge key={k} solid tone="info" title={jobs!.jobs.filter((j) => j.kind === k && j.text).map((j) => j.text).join(" · ") || undefined}>
          <span>{k === "tap" ? "Tap" : k === "sink" ? "Countersink" : "Fit"}</span>
          {k === "tap" && screw && <span translate="no">{screw}</span>}
        </Badge>
      ))}
    </div>
  );
}
