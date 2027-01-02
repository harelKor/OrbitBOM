"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { saveFind } from "@/app/(app)/inventory/find/actions";
import { ShopMap } from "@/components/map/ShopMap";
import { Avatar } from "@/components/ui/Avatar";
import { celebrate } from "@/components/ui/celebrate";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { NEAR, pointsFor, RIGHT } from "@/lib/find/find";
import { placeIndex, zoneOf } from "@/lib/inventory/places";
import { safeAction } from "@/lib/safeAction";
import type { FindDay, FindItem } from "@/lib/data/find";

const word = (points: number) => (points === RIGHT ? "Right!" : points === NEAR ? "Close: the right zone, another drawer" : "Not there");
const tone = (points: number) => (points === RIGHT ? "text-ok" : points === NEAR ? "text-warn" : "text-bad");

// One item at a time over the map: tap its drawer, see where it really is, go on. After the last one the
// round is kept and today's table shows.
export function FindGame({ items, places, board, mine, streak }: FindDay) {
  const [answers, setAnswers] = useState<{ item: string; place: string | null }[]>([]);
  const [shown, setShown] = useState(false); // the last answer's place is on the map, before the next item
  const [saving, setSaving] = useState(false);
  const started = useRef<number | null>(null);
  const byId = placeIndex(places);
  const points = (a: { item: string; place: string | null }) => pointsFor(a.place, items.find((i) => i.id === a.item)?.place ?? "", (id) => zoneOf(id, byId)?.id);

  const at = shown ? answers.length - 1 : answers.length;
  const item = items[at];
  const playing = !mine && !!item;
  const score = answers.reduce((n, a) => n + points(a), 0);
  const last = at === items.length - 1;

  const answer = (place: string | null) => {
    if (shown || !item) return;
    started.current ??= Date.now();
    setAnswers([...answers, { item: item.id, place }]);
    setShown(true);
  };
  const next = async () => {
    if (!last) return setShown(false);
    setSaving(true);
    const r = await safeAction(() => saveFind({ answers, seconds: Math.round((Date.now() - (started.current ?? Date.now())) / 1000) }));
    setSaving(false);
    if (r.error) return toast(r.error, true);
    if (score === items.length * RIGHT) celebrate();
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div>
          <Link href="/inventory" className="text-sm text-muted hover:text-accent">
            Inventory
          </Link>
          <h1 className="display text-3xl text-accent">Find it</h1>
        </div>
        {streak > 1 && <span className="text-sm font-semibold text-muted">{streak} days in a row</span>}
      </div>

      {items.length === 0 && !mine && <p className="panel p-6 text-sm text-muted">Too few items have a drawer on the shop map yet. Give items their place in Inventory, and a round opens here every day.</p>}

      {playing && (
        <>
          <div className="panel flex items-center gap-3 p-3">
            <span className="thumb-well flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl">
              {/* eslint-disable-next-line @next/next/no-img-element -- short-lived R2 links */}
              {item.thumbUrl ? <img src={item.thumbUrl} alt="" className="h-full w-full object-contain p-1" /> : <Icon name="box" className="h-7 w-7 text-subtle" />}
            </span>
            <div className="min-w-0 flex-1" aria-live="polite">
              <div translate="no" dir="auto" className="leading-snug font-semibold wrap-anywhere">{item.name}</div>
              {shown ? <div className={`text-sm font-semibold ${tone(points(answers[at]))}`}>{word(points(answers[at]))}</div> : <div className="text-sm text-muted">Where is it?</div>}
            </div>
            {shown ? (
              <button type="button" className="btn-primary min-h-11 shrink-0" disabled={saving} onClick={next}>
                {last ? "Finish" : "Next"}
              </button>
            ) : (
              <button type="button" className="btn min-h-11 shrink-0" onClick={() => answer(null)}>
                Show me
              </button>
            )}
          </div>
          <div className="flex gap-1.5" aria-hidden>
            {items.map((i, n) => {
              const a = answers[n];
              const p = a ? points(a) : null;
              return <span key={i.id} className={`h-1.5 flex-1 rounded-full ${p === null ? (n === at ? "bg-accent/40" : "bg-line") : p === RIGHT ? "bg-emerald-500" : p === NEAR ? "bg-amber-400" : "bg-rose-500"}`} />;
            })}
          </div>
          {/* A new map for each item, so it opens on the whole shop and not where the last one was. */}
          <ShopMap
            key={item.id}
            places={places}
            mode={shown ? "browse" : "pick"}
            selectedId={shown ? item.place : null}
            find={shown ? item.place : null}
            findKey={shown ? 1 : 0}
            onPick={(id) => answer(id)}
            className="h-[min(62dvh,36rem,130vw)] w-full"
          />
        </>
      )}

      {mine && (
        <>
          <div className="panel p-5 text-center">
            <div className="text-4xl font-bold tabular-nums">
              <bdi dir="ltr">
                {mine.points}/{mine.outOf}
              </bdi>
            </div>
            <div className="text-sm text-muted">Five new items tomorrow</div>
          </div>
          <Results items={items} answers={mine.answers} points={points} />
        </>
      )}

      {board.length > 0 && (mine || !answers.length) && (
        <section>
          <h2 className="mb-2 font-medium">Today</h2>
          <ol className="panel divide-y divide-line">
            {board.map((b, i) => (
              <li key={i} className={`flex min-h-12 items-center gap-3 px-4 py-1.5 ${b.me ? "bg-accent/5" : ""}`}>
                <span className="w-5 shrink-0 text-sm text-muted tabular-nums">{i + 1}</span>
                <Avatar name={b.name} src={b.picture} size={28} />
                <bdi translate="no" className="min-w-0 flex-1 truncate font-medium">{b.name}</bdi>
                <span className="shrink-0 text-sm text-muted tabular-nums">{Math.floor(b.seconds / 60)}:{String(b.seconds % 60).padStart(2, "0")}</span>
                <span className="w-12 shrink-0 text-end font-semibold tabular-nums">
                  <bdi dir="ltr">
                    {b.points}/{b.outOf}
                  </bdi>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

function Results({ items, answers, points }: { items: FindItem[]; answers: { item: string; place: string | null }[]; points: (a: { item: string; place: string | null }) => number }) {
  const rows = answers.flatMap((a) => {
    const item = items.find((i) => i.id === a.item);
    return item ? [{ item, p: points(a) }] : [];
  });
  if (!rows.length) return null;
  return (
    <ul className="panel divide-y divide-line">
      {rows.map(({ item, p }) => (
        <li key={item.id}>
          <Link href={`/inventory/item/${item.id}`} className="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-raised">
            <span translate="no" dir="auto" className="min-w-0 flex-1 truncate">{item.name}</span>
            <span className={`shrink-0 text-sm font-semibold tabular-nums ${tone(p)}`}>{p}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
