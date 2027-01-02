"use client";

import { Icon, type IconName } from "@/components/ui/Icon";
import { costHint, type CALL_COSTS } from "@/config/callCosts";
import type { useBomUpdate } from "./useBomUpdate";
import type { useModelUpdate } from "./useModelUpdate";

type Update = ReturnType<typeof useBomUpdate> | ReturnType<typeof useModelUpdate>;

// Update BOM, Update CAD and Update Basepart look and answer the same wherever they stand: what it does, what it's doing
// now, or what came out.
export function UpdateButton({ u, disabled, icon, title, sub, main = false, cost, waiting = 0, onPress }: { u: Update; disabled: boolean; icon: IconName; title: string; sub: string; main?: boolean; cost: (typeof CALL_COSTS)[keyof typeof CALL_COSTS]; waiting?: number; onPress?: () => void }) {
  const say = u.status ?? (u.reopen ? (waiting ? `${waiting} ${waiting === 1 ? "change" : "changes"} waiting` : "Checked: press to commit") : null);
  return (
    <div>
      <button
        type="button"
        disabled={disabled}
        aria-busy={u.busy}
        onClick={() => (u.reopen ? u.reopen() : onPress ? onPress() : u.check())}
        className={`press flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-start active:scale-[0.99] disabled:cursor-wait ${main ? "border-accent bg-accent text-white hover:bg-accent-hover" : "border-line-strong bg-surface text-fg hover:border-accent/60 hover:bg-raised"}`}
        {...(u.reopen ? {} : costHint(cost))}
      >
        {u.busy ? <span className={`size-5 shrink-0 animate-spin rounded-full border-2 ${main ? "border-white/30 border-t-white" : "border-accent/30 border-t-accent"}`} aria-hidden /> : <Icon name={icon} className={`h-5 w-5 shrink-0 ${main ? "" : "text-accent"}`} />}
        <span className="min-w-0 flex-1">
          <b className="block">{title}</b>
          <span className={`block text-xs ${main ? "text-white/85" : "text-muted"}`}>{say ?? sub}</span>
        </span>
      </button>
      {u.note && !u.busy && <p className={`mt-1 px-1 text-xs ${u.note.bad ? "text-bad" : "text-fg-2"}`}>{u.note.text}</p>}
    </div>
  );
}
