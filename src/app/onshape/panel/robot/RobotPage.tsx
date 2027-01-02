"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LocalTime } from "@/components/ui/LocalTime";
import { groupsOf, type RobotNumbersNow, type Row, type WholeRobot } from "@/lib/panel/wholeRobot";
import { misplaced } from "@/lib/panel/wholeRobotRun";
import { Again, Head } from "../Head";
import { useBridge } from "../live/useBridge";
import { NeedsExtension } from "../NeedsExtension";
import { Section, Status } from "../ui";
import { Ended } from "./Ended";
import { SystemRow } from "./SystemRow";
import { useSystems } from "./useSystems";

// Every system of the robot and where it stands in the robot's assembly (Harel, 2027-01-01), in the order it's worked
// through: what to update, what isn't in, what needs something else first, and last the ones that are fine.
export function RobotPage({ query, tab, robot, now, can }: { query: string; tab: string; robot: WholeRobot; now: RobotNumbersNow | null; can: boolean }) {
  const b = useBridge();
  const router = useRouter();
  const s = useSystems(b, robot, tab);
  const { call, seen, doing } = s;
  const [away, setAway] = useState<string[]>([]); // systems whose parts aren't where their own CAD has them
  useEffect(() => {
    if (!seen) return;
    let live = true;
    misplaced(call, seen).then((ids) => live && setAway(ids), () => {});
    return () => {
      live = false;
    };
  }, [call, seen]);

  const busy = !!doing;
  const head = (
    <Head title="Systems" query={query} robot={robot.label} name={robot.name} busy={busy}>
      {seen && (
        <Again
          onClick={() => {
            router.refresh(); // somebody may have pressed Update CAD since
            s.reread();
          }}
          disabled={busy}
        />
      )}
    </Head>
  );
  const said = (text: React.ReactNode) => (
    <div className="text-sm">
      {head}
      <div className="p-4 text-muted">{text}</div>
    </div>
  );
  if (b.bridge < 2) return said(<NeedsExtension />);
  if (b.place && !s.r && !busy) return said(b.place.wvm === "w" ? "Another tab is open. Go back to the robot's own assembly." : "A version is open here. Open the document itself to work on the robot.");
  if (!seen) return said(s.error ?? "Reading the robot's assembly…");

  const g = groupsOf(seen.rows);
  const ids = (rows: Row[]) => rows.map((x) => x.system.id);
  const all = "btn-primary h-8 shrink-0 px-3 text-xs active:scale-[0.98]";
  const list = (rows: Row[]) => (
    <ul>
      {rows.map((row) => (
        <SystemRow
          key={row.system.id}
          row={row}
          misplaced={away.includes(row.system.id)}
          can={can}
          busy={busy}
          call={call}
          onPick={() => b.ask("select", { items: row.copies.map((c) => ({ path: [c.id] })) }).catch(() => {})}
          onInsert={() => s.insert([row.system.id])}
          onUpdate={() => s.update([row.system.id])}
          onPlace={() => s.place([row.system.id])}
        />
      ))}
    </ul>
  );
  return (
    <div className="text-sm">
      {head}
      <Status doing={doing} undo={can ? s.undo : null} onUndo={s.back}>
        {s.result && <Ended result={s.result} />}
      </Status>
      {s.error && !busy && <p className="border-b border-line px-3 py-2 text-xs text-bad">{s.error}</p>}
      {g.update.length > 0 && (
        <Section
          title="To update"
          n={g.update.length}
          right={
            can && g.update.length > 1 ? (
              <button onClick={() => s.update(ids(g.update))} disabled={busy} className={all}>
                Update all
              </button>
            ) : null
          }
        >
          {list(g.update)}
        </Section>
      )}
      {g.insert.length > 0 && (
        <Section
          title="Not in the robot"
          n={g.insert.length}
          right={
            can && g.insert.length > 1 ? (
              <button onClick={() => s.insert(ids(g.insert))} disabled={busy} className={all}>
                Insert all
              </button>
            ) : null
          }
        >
          {list(g.insert)}
        </Section>
      )}
      {g.rest.length > 0 && (
        <Section title="Needs something first" n={g.rest.length}>
          {list(g.rest)}
        </Section>
      )}
      {g.fine.length > 0 && (
        <Section title="Up to date" n={g.fine.length}>
          {list(g.fine)}
        </Section>
      )}
      {!seen.rows.length && <p className="p-4 text-muted">This robot has no systems in OrbitParts yet.</p>}
      {now && <Numbers now={now} robotId={robot.robotId} />}
      <p className="px-3 py-2.5 text-xs text-muted">A system&apos;s newest is its last Update CAD.</p>
    </div>
  );
}

// OrbitParts' own numbers, from the last Design check of its 3D model: shown here, run on the CAD page.
function Numbers({ now, robotId }: { now: RobotNumbersNow; robotId: string }) {
  const over = now.kg !== null && now.limitKg !== null && now.kg > now.limitKg;
  const many = now.overlaps.reduce((n, o) => n + o.n, 0);
  return (
    <Section
      title="Design check"
      right={
        <a href={`/robots/${robotId}/cad-review`} target="_blank" rel="noreferrer" className="text-xs font-semibold text-accent hover:underline">
          {now.check && !now.check.old ? "Open ↗" : "Run it ↗"}
        </a>
      }
    >
      <div className="space-y-1 px-3 text-xs text-fg-2">
      {!now.check ? (
        <p>Never run on this robot: it tells the weight and where systems overlap.</p>
      ) : (
        <>
          <p className="tabular-nums">
            {now.kg !== null && <b className={over ? "text-bad" : "text-fg"}>{now.limitKg !== null ? `${now.kg} of ${now.limitKg} kg` : `${now.kg} kg`}</b>}
            {now.kg !== null && " · "}
            {many ? <b className="text-bad">{many === 1 ? "1 overlap between systems" : `${many} overlaps between systems`}</b> : "no overlaps between systems"}
          </p>
          {now.overlaps.slice(0, 5).map((o) => (
            <p key={o.pair.join()} className="tabular-nums">
              <span translate="no">{o.pair.join(" – ")}</span>: {o.n}
            </p>
          ))}
          <p className={now.check.old ? "text-warn" : "text-muted"}>
            <LocalTime at={now.check.at} style="ago" />
            {now.check.old && " · the CAD changed since"}
          </p>
        </>
      )}
      </div>
    </Section>
  );
}
