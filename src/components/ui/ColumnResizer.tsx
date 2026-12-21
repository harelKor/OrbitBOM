"use client";

// The drag strip on a side column's edge (the pages and robots columns, the Naming panel): a thin
// accent line on hover, wider to hit on touch. While dragging it only calls `show` once a frame
// (the caller writes a CSS variable, no React render per frame) and hands the width over on
// release. Double-click goes back to normal.
export type ResizePlan = {
  from: number; // the width now
  min: number;
  max: number;
  scale?: number; // screen px per stored px (the shell's --ui on a small PC screen)
  show: (w: number) => void;
};

export function ColumnResizer({
  edge,
  label,
  begin,
  onDone,
  onReset,
  className = "",
}: {
  edge: "left" | "right"; // the column's edge the strip sits on; dragging away from the column widens it
  label: string;
  begin: (handle: HTMLElement) => ResizePlan | null;
  onDone: (w: number) => void;
  onReset: () => void;
  className?: string;
}) {
  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const handle = e.currentTarget;
    const plan = begin(handle);
    if (!plan) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const scale = plan.scale ?? 1;
    const x0 = e.clientX;
    let next = plan.from;
    let frame = 0;
    const move = (ev: PointerEvent) => {
      const dx = (edge === "right" ? ev.clientX - x0 : x0 - ev.clientX) / scale;
      next = Math.round(Math.min(plan.max, Math.max(plan.min, plan.from + dx)));
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => plan.show(next));
    };
    const end = () => {
      cancelAnimationFrame(frame);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      document.body.classList.remove("select-none", "cursor-col-resize");
      onDone(next);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    document.body.classList.add("select-none", "cursor-col-resize");
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title="Drag to resize, double-click to reset"
      onPointerDown={start}
      onDoubleClick={onReset}
      className={`group absolute inset-y-0 z-10 w-3 cursor-col-resize touch-none pointer-coarse:w-6 ${
        edge === "right" ? "-right-1.5 pointer-coarse:-right-3" : "-left-1.5 pointer-coarse:-left-3"
      } ${className}`}
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-accent opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-active:opacity-100" />
    </div>
  );
}
