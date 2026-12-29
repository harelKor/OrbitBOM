import type { CommentRobot } from "@/lib/reviews/robots";

// Which robot a comment is on (Harel, 2026-12-29): Robot A filled, Robot B outlined, wherever comments show.
// Nothing until the season's Robot A was uploaded.
export function RobotTag({ robot }: { robot?: Pick<CommentRobot, "label" | "away"> }) {
  if (!robot) return null;
  return (
    <span
      className={`shrink-0 rounded-full border px-2 py-0.5 text-[0.6875rem] font-semibold whitespace-nowrap ${robot.label === "Robot A" ? "border-accent bg-accent text-white" : "border-accent/60 text-accent-hover"}`}
      title={robot.away ? "Written on the other robot. Tap the comment to see it there" : undefined}
    >
      {robot.label}
    </span>
  );
}
