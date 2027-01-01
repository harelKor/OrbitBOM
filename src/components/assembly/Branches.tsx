"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { placeKey, ROBOT, subColor, type Place } from "@/lib/assembly/groups";
import { hasJobs, jobsOf } from "@/lib/assembly/jobs";
import type { Readiness } from "@/lib/assembly/ready";
import type { Book } from "@/lib/assembly/view";
import { jobKey, JobMap } from "./JobMap";
import { Progress } from "./Progress";

// The branches (Harel, 2026-11-10): the robot, its systems down a line, and each system's
// sub-assemblies branching off it, like a version tree. Where you are is marked; a tap on any
// row goes there. The open system's sub-assemblies are unfolded, the others fold. The robot is a
// branch like the others, with its own steps (Harel, 2026-12-20). Only places to go to: a step is a card
// on its place's page, never a row here (Harel, 2026-12-26). A system whose steps are in jobs unfolds into
// them and its sub-assemblies together, with what waits for what (JobMap, Harel 2027-01-01).
export function Branches({
  book,
  ready,
  robotName,
  at,
  job,
  onOpen,
  onFold,
}: {
  book: Book;
  ready: Readiness;
  robotName: string;
  at: Place;
  job: string | null;
  onOpen: (p: Place | null, job: string | null) => void;
  onFold?: () => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(at.systemId ? [at.systemId] : []));
  const toggle = (id: string) =>
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const here = jobKey(at, job);
  return (
    <section>
      {/* The phone's sheet has the title already. */}
      {onFold && (
        <div className="mb-2 flex items-center justify-between">
          <h2 className="label">Branches</h2>
          <button type="button" onClick={onFold} aria-expanded title="Hide branches" className="press -my-1 -mr-1 flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-fg pointer-coarse:h-9 pointer-coarse:w-9">
            <Icon name="chevron" className="h-4 w-4" />
          </button>
        </div>
      )}
      <Row here={here === placeKey(ROBOT)} trail={!!at.systemId} onClick={() => onOpen(null, null)}>
        <span translate="no" dir="auto" className="min-w-0 flex-1 truncate font-semibold">{robotName}</span>
        <Progress {...book.progress(ROBOT)} />
      </Row>
      <ol className="relative ml-[13px] border-l-2 border-line">
        {book.systems.map((s) => {
          const sysPlace = { systemId: s.id, sub: null };
          const isHere = here === placeKey(sysPlace);
          const inside = at.systemId === s.id;
          const listed = s.subs;
          const unfolded = open.has(s.id) || inside;
          const jobs = hasJobs(book, s.id);
          return (
            <li key={s.id} className="relative pt-1.5 pl-4">
              {/* the branch off the trunk */}
              <span className="absolute top-[19px] left-0 h-0.5 w-3 bg-line" />
              <Row here={isHere} trail={inside && !isHere} onClick={() => onOpen(sysPlace, null)}>
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate font-semibold">{s.name}</span>
                <Progress {...book.progress(sysPlace)} />
              </Row>
              {jobs && (
                <>
                  {!inside && (
                    <button onClick={() => toggle(s.id)} className="press ml-1.5 text-[0.6875rem] text-subtle hover:text-fg pointer-coarse:min-h-8" aria-expanded={unfolded}>
                      {unfolded ? "▾" : "▸"} <span>{`${jobsOf(book, s.id).length} jobs`}</span>
                    </button>
                  )}
                  {unfolded && <JobMap book={book} ready={ready} systemId={s.id} here={here} onOpen={onOpen} />}
                </>
              )}
              {!jobs && listed.length > 0 && (
                <>
                  {!inside && (
                    <button onClick={() => toggle(s.id)} className="press ml-1.5 text-[0.6875rem] text-subtle hover:text-fg pointer-coarse:min-h-8" aria-expanded={unfolded}>
                      {unfolded ? "▾" : "▸"} {listed.length} sub-assembl{listed.length === 1 ? "y" : "ies"}
                    </button>
                  )}
                  {unfolded && (
                    <ol className="relative mt-0.5 ml-[9px] border-l-2 border-line">
                      {listed.map((x) => {
                        const p = { systemId: s.id, sub: x.code };
                        return (
                          <li key={x.code} className="relative pt-1 pl-4">
                            <span className="absolute top-[17px] left-0 h-0.5 w-3 bg-line" />
                            <Row here={here === placeKey(p)} dot={subColor(x.code)} onClick={() => onOpen(p, null)}>
                              <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{x.name}</span>
                              <Progress {...book.progress(p)} />
                            </Row>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function Row({ here, trail = false, dot, onClick, children }: { here: boolean; trail?: boolean; dot?: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-current={here ? "location" : undefined}
      className={`press relative flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm pointer-coarse:min-h-10 ${
        here ? "bg-accent/15 text-fg ring-2 ring-accent" : trail ? "text-fg hover:bg-raised" : "text-fg-2 hover:bg-raised hover:text-fg"
      }`}
    >
      <span
        className={`h-3 w-3 shrink-0 rounded-full border-2 ${here ? "border-accent bg-accent" : trail ? "border-accent bg-surface" : "border-line-strong bg-surface"}`}
        style={dot && !here ? { background: dot, borderColor: dot } : undefined}
      />
      {children}
      {here && <span className="shrink-0 text-[0.6875rem] font-bold text-accent">you</span>}
    </button>
  );
}
