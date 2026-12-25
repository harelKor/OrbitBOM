"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { useMode } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { toast } from "@/components/ui/Toaster";
import type { IssueView } from "@/lib/data/issues";
import type { MemberOption } from "@/lib/data/lends";
import { ABOUT_LABEL, canWorkIssue, causeLabel, changeLabel, lessonsOf, lessonsText } from "@/lib/issues/rules";
import { BrokeWindow } from "./BrokeWindow";
import { IssueCard } from "./IssueCard";
import { IssueWindow } from "./IssueWindow";

type Tab = "open" | "closed" | "lessons";
const EMPTY = { open: "Nothing is broken.", closed: "Nothing closed yet.", lessons: "No lessons yet. They come from closed issues, with why each part broke." };

// The robot's Issues page: Open first, then Closed and the season's Lessons. `issues`: every robot of
// the season (Lessons reads them all, the lists only this robot's).
export function IssuesView({ robotId, issues, systems, owners, memberId, isMentor }: { robotId: string; issues: IssueView[]; systems: { id: string; name: string }[]; owners: MemberOption[]; memberId: string; isMentor: boolean }) {
  const { mode } = useMode();
  const who = useMemo(() => ({ mode, memberId, isMentor }), [mode, memberId, isMentor]);
  const mine = useMemo(() => issues.filter((i) => i.robotId === robotId), [issues, robotId]);
  // The open window is in the address, so a link, a notification and Back all work.
  const pathname = usePathname();
  const openId = useSearchParams().get("open");
  const open = openId ? mine.find((i) => i.id === openId) : undefined;
  const setOpen = useCallback((id: string | null) => window.history.replaceState(null, "", id ? `${pathname}?open=${id}` : pathname), [pathname]);
  const [tab, setTab] = useState<Tab>(open?.state === "closed" ? "closed" : "open");
  const [system, setSystem] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [adding, setAdding] = useState(false);

  const count = mine.filter((i) => i.state !== "closed").length;
  const list = mine.filter((i) => (i.state === "closed") === (tab === "closed") && (!system || i.systemId === system) && (!onlyMine || i.owner?.id === memberId));
  const lessons = useMemo(() => lessonsOf(issues), [issues]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lessonsText(lessons));
      toast("Copied.");
    } catch {
      toast("Couldn't copy.", true);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Issues"
          value={tab}
          onChange={setTab}
          options={[
            { value: "open", label: `Open (${count})` },
            { value: "closed", label: "Closed" },
            { value: "lessons", label: "Lessons" },
          ]}
        />
        {tab === "lessons" ? (
          lessons.length > 0 && (
            <button type="button" className="btn min-h-10 active:scale-[0.98]" onClick={copy}>
              Copy list
            </button>
          )
        ) : (
          <>
            <select className="input min-h-10 w-auto max-w-48" aria-label="System" value={system} onChange={(e) => setSystem(e.target.value)}>
              <option value="">
                All systems
              </option>
              {systems.map((s) => (
                <option key={s.id} translate="no" value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine((v) => !v)} className={`btn min-h-10 active:scale-[0.98] ${onlyMine ? "border-accent bg-accent/10 text-accent" : ""}`}>
              My jobs
            </button>
          </>
        )}
        {canWorkIssue(who) && (
          <button type="button" className="btn-primary ml-auto min-h-10 active:scale-[0.98]" onClick={() => setAdding(true)}>
            + New issue
          </button>
        )}
      </div>

      {tab === "lessons" ? (
        lessons.length ? (
          <div className="space-y-6">
            {lessons.map((s) => (
              <section key={s.system ?? ""} className="space-y-2">
                <h2 className="text-lg font-semibold">{s.system ? <span translate="no">{s.system}</span> : "Whole robot"}</h2>
                <ul className="grid gap-3 lg:grid-cols-2">
                  {s.lessons.map((l) => (
                    <li key={l.issues[0].id} className="panel space-y-2 p-4">
                      <div className="flex flex-wrap items-baseline gap-x-3">
                        <h3 className="font-semibold">{l.name ? <span translate="no">{l.name}</span> : ABOUT_LABEL[l.about]}</h3>
                        {l.times > 1 && <span className="text-sm font-semibold text-rose-600 dark:text-rose-300">{`Broke ${l.times} times`}</span>}
                      </div>
                      {l.issues.map((i) => (
                        <div key={i.id} className="space-y-0.5 border-t border-line pt-2 text-sm">
                          {i.what && (
                            <p dir="auto" translate="no" className="text-fg-2">
                              {i.what}
                            </p>
                          )}
                          {i.causeKind && (
                            <p>
                              <span className="font-semibold">Why it broke</span>
                              {": "}
                              <span>{causeLabel(i.causeKind)}</span>
                              {i.cause && (
                                <span dir="auto" translate="no">
                                  {`. ${i.cause}`}
                                </span>
                              )}
                            </p>
                          )}
                          <p>
                            <span className="font-semibold">What we change</span>
                            {": "}
                            {(i.change !== "other" || !i.lesson) && <span>{changeLabel(i.change)}</span>}
                            {i.lesson && (
                              <span dir="auto" translate="no">
                                {i.change === "other" ? i.lesson : `. ${i.lesson}`}
                              </span>
                            )}
                          </p>
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <Empty text={EMPTY.lessons} />
        )
      ) : list.length ? (
        <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {list.map((i) => (
            <li key={i.id}>
              <IssueCard issue={i} onOpen={setOpen} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty text={mine.some((i) => (i.state === "closed") === (tab === "closed")) ? "Nothing here with these filters." : EMPTY[tab]} />
      )}

      {open && <IssueWindow key={open.id} issue={open} owners={owners} who={who} onClose={() => setOpen(null)} />}
      {adding && (
        <BrokeWindow
          robotId={robotId}
          systems={systems}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            setTab("open");
          }}
        />
      )}
    </div>
  );
}

const Empty = ({ text }: { text: string }) => (
  <div className="flex flex-col items-center gap-2 py-16 text-muted">
    <Icon name="alert" className="h-8 w-8 text-subtle" />
    <p>{text}</p>
  </div>
);
