"use client";

import type { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { SceneTools } from "@/components/dashboard/ModelCanvas";
import { ModelToggle, type ModelKind } from "@/components/dashboard/ModelToggle";
import { Segmented } from "@/components/ui/Segmented";
import type { CadPair } from "@/lib/data/cadPair";
import type { ReviewComment } from "@/lib/data/cadReview";
import { robotHref } from "@/lib/reviews/robots";
import type { CommentDraft } from "./ReviewScreen";

// Robot A | Robot B beside Basepart | Final (Harel, 2026-12-29). The two are pages of their own, so a press
// goes to the other robot's page at the same place: its model, the same system isolated and the 3D view in
// the hash. In place of this page in the history, as Basepart | Final is: Back leaves the CAD page.

// "open": the comment's window, with its part shown; "show": its part tag; "view": the author's view.
type Goal = { comment: ReviewComment; how: "open" | "show" | "view" };
export type RobotPair = CadPair & { comments: ReviewComment[] }; // `comments`: the other robot's

// What goes along to the other page and isn't its address: the comment being written, and the one pressed.
type Carried = { robotId: string; at: number; draft: CommentDraft | null; goal: Goal | null };
let carried: Carried | null = null;
const KEEP_MS = 60_000; // a page that never opened doesn't hand its comment to a later visit
const carriedTo = (robotId: string) => (carried?.robotId === robotId && Date.now() - carried.at < KEEP_MS ? carried : null);
const WARM_MS = 20_000; // a page asked for ahead is kept 30 s

export type RobotsHere = {
  label: string;
  other: string;
  comments: ReviewComment[]; // the other robot's, of the system isolated here when one is
  pending: boolean;
  goal: Goal | null; // the comment pressed on the other robot's page, until it's shown here
  arrived: () => void;
  go: (hash: string, goal?: Goal) => void;
  warm: () => void; // the pointer is on the switch: ask for the other page
};

export function useRobotSwitch(robotId: string, pair: RobotPair | null, at: { systemId: string | null; kind: ModelKind; draft: () => CommentDraft | null }): { robots?: RobotsHere; draft: CommentDraft | null } {
  const router = useRouter();
  const [came] = useState(() => carriedTo(robotId));
  const [goal, setGoal] = useState(came?.goal ?? null);
  useEffect(() => {
    if (came) carried = null;
  }, [came]);
  const [pending, start] = useTransition();
  const warmed = useRef({ href: "", at: 0 });
  const { systemId, kind } = at;
  const comments = useMemo(() => pair?.comments.filter((c) => !systemId || c.robot?.system?.id === systemId) ?? [], [pair, systemId]);
  if (!pair) return { draft: came?.draft ?? null };
  const place = (model: ModelKind) => ({ systemId: systemId && pair.twins[systemId], model: model === "basepart" && !pair.other.basepart ? ("final" as const) : model });
  return {
    draft: came?.draft ?? null,
    robots: {
      label: pair.label,
      other: pair.other.label,
      comments,
      pending,
      goal,
      arrived: () => setGoal(null),
      go: (hash, to) => {
        // Shown there as its own, not as the other robot's.
        const mine = to && { ...to, comment: { ...to.comment, robot: to.comment.robot && { ...to.comment.robot, away: false, system: null } } };
        carried = { robotId: pair.other.id, at: Date.now(), draft: at.draft(), goal: mine ?? null };
        start(() => router.replace(robotHref(pair.other.id, { ...place(to?.comment.model ?? kind), hash }), { scroll: false }));
      },
      warm: () => {
        const href = robotHref(pair.other.id, place(kind));
        if (warmed.current.href === href && Date.now() - warmed.current.at < WARM_MS) return;
        warmed.current = { href, at: Date.now() };
        router.prefetch(href, { kind: "full" as PrefetchKind });
      },
    },
  };
}

// The comment pressed on the other robot's page, shown here once its 3D view is in.
export function useArrival(robots: RobotsHere | undefined, tools: SceneTools | null, kind: ModelKind, focus: (c: ReviewComment) => void) {
  const now = useRef({ robots, focus });
  useEffect(() => {
    now.current = { robots, focus };
  });
  const goal = robots?.goal ?? null;
  useEffect(() => {
    if (!goal || !tools || goal.comment.model !== kind) return;
    let live = true;
    void tools.whenLoaded().then(() => {
      if (!live) return;
      if (goal.how !== "view" && goal.comment.partKey) now.current.focus(goal.comment);
      now.current.robots?.arrived();
    });
    return () => {
      live = false;
    };
  }, [goal, tools, kind]);
}

type Models = { kind: ModelKind; both: boolean; onKind: (k: ModelKind) => void };

// Basepart | Final and Robot A | Robot B side by side; each only when there are two to choose from.
export function ViewSwitches({ models, robots, onRobot }: { models?: Models; robots?: RobotsHere; onRobot: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 lg:justify-center">
      {models?.both && <ModelToggle value={models.kind} onChange={models.onKind} />}
      {robots && (
        <div onPointerEnter={robots.warm} onPointerDown={robots.warm} onFocus={robots.warm}>
          <Segmented
            label="Robot"
            value={robots.pending ? robots.other : robots.label}
            onChange={onRobot}
            options={[
              { value: "Robot A", label: "Robot A" },
              { value: "Robot B", label: "Robot B" },
            ]}
          />
        </div>
      )}
    </div>
  );
}
