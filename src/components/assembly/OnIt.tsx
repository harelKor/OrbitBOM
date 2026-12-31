"use client";

import { useEffect, useRef, useState } from "react";
import { workOnAssemblyStep } from "@/app/(app)/robots/[robotId]/assembly/actions";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import type { Book } from "@/lib/assembly/view";
import { firstName, shownWorker, workerOf, type OwnWork, type Worker } from "@/lib/assembly/working";
import type { AssemblyStep } from "@/lib/data/assembly";
import { safeAction } from "@/lib/safeAction";

// "I'm on it" on a step (Harel, 2026-12-29): the others see the first name on its card and in Next steps.
// The rules are in lib/assembly/working.ts.

export type Me = { id: string; name: string };

export function useWorking({ robotId, me, book, page, isDone }: { robotId: string; me: Me | undefined; book: Book; page: unknown; isDone: (s: AssemblyStep) => boolean }) {
  const [own, setOwn] = useState<OwnWork | null>(null);
  const latest = useRef(page);
  const turn = useRef(0); // an answer to a press before the last one changes nothing
  useEffect(() => {
    latest.current = page;
  }, [page]);
  const on = (s: AssemblyStep) => (isDone(s) ? null : shownWorker(own, page, s));
  const who = (s: AssemblyStep) => (isDone(s) ? null : workerOf(book, s, on));
  const press = async (s: AssemblyStep) => {
    if (!me) return;
    const start = on(s)?.id !== me.id;
    let there = start ? who(s) : null;
    if (there?.id === me.id) there = null; // on the sub-assembly it is in
    const mine = ++turn.current;
    const say = (next: (o: OwnWork | null) => OwnWork | null) => {
      if (turn.current === mine) setOwn(next);
    };
    for (;;) {
      if (there && !(await askConfirm({ title: `Take over from ${there.by}?`, body: "It becomes yours.", confirm: "I'm on it" }))) return say(() => null);
      say(() => ({ on: start ? s.id : null, me: { id: me.id, by: firstName(me.name), since: "" }, until: null }));
      const over: string | null = there?.id ?? null;
      const r = await safeAction(() => workOnAssemblyStep(robotId, s.id, start, over));
      if (r.error) {
        say(() => null);
        return toast(r.error, true);
      }
      // Somebody pressed it since this page was read.
      if (r.by) {
        there = r.by;
        continue;
      }
      return say((o) => o && { ...o, until: latest.current });
    }
  };
  return { on, who, press };
}

export function OnItButton({ mine, onPress }: { mine: boolean; onPress: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={mine}
      onClick={onPress}
      className={`press inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border px-3 font-semibold active:scale-[0.98] ${mine ? "border-accent bg-accent text-white" : "border-accent/60 text-accent hover:bg-accent/10"}`}
    >
      <Icon name={mine ? "check" : "wrench"} className="h-4 w-4" />
      <span>I&apos;m on it</span>
    </button>
  );
}

// Who is building it, on its title; the member's own shows on the button once it's open.
export function OnItName({ worker, mine }: { worker: Worker; mine: boolean }) {
  return (
    <p className="flex items-center gap-1 text-xs font-semibold text-accent">
      <Icon name="wrench" className="h-3.5 w-3.5 shrink-0" />
      {mine ? <span>You&apos;re on it</span> : <span translate="no" dir="auto" className="truncate">{worker.by}</span>}
    </p>
  );
}
