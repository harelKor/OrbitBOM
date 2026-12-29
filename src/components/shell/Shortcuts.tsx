"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { ShellRobot } from "@/lib/data/shell";
import { pageOfKey } from "./shortcutKeys";
import { useRobotContext } from "./useRobotContext";

// Shift + a letter jumps to a main page, not while typing (Ctrl+Z / Undo lives in UndoRedo).
// Robot pages go to the robot the left nav points at.
export function Shortcuts({ robots, lastRobotId }: { robots: ShellRobot[]; lastRobotId: string | null }) {
  const router = useRouter();
  const { robot } = useRobotContext(robots, lastRobotId);
  const base = robot ? `/robots/${robot.id}` : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      // Not while a window is open (its own keys, or a half-filled form, would be lost), nor when
      // something on the page already used the key (the 3D view's Shift+letter tools).
      if (e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const page = pageOfKey(e.key);
      const href = page && (page.robot ? base && `${base}${page.href}` : page.href);
      if (!href) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      // The 3D view's keys are read after this one (Shift+H shows its sketches): theirs wins.
      setTimeout(() => {
        if (!e.defaultPrevented) router.push(href);
      });
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [base, router]);

  return null;
}
