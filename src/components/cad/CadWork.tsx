"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useOptimistic, useState, useTransition } from "react";
import { setReviewCommentStatus } from "@/app/(app)/review-comments-actions";
import { suggestParts } from "@/app/(app)/parts-actions";
import { BomProvider, type InventoryName } from "@/components/bom/BomContext";
import { BulkEditBar } from "@/components/bom/BulkEditBar";
import { CardSuggest } from "@/components/bom/CardSuggest";
import { AddProcessField, MachineField, MaterialField, TypeField, slotsOf } from "@/components/bom/fields";
import { ReleaseChecklist } from "@/components/bom/ReleaseChecklist";
import { usePartDetails } from "@/components/bom/PartDetailsHost";
import { partTitle, type CardPart } from "@/components/bom/types";
import { usePartSave } from "@/components/bom/usePartSave";
import { LazyDrawingEditor } from "@/components/drawing/LazyDrawingEditor";
import { makeSystemDrawings } from "@/components/drawing/makeDrawings";
import { Tag, Thumbs } from "@/components/fab/work/parts";
import { QaChecklist } from "@/components/qa/QaChecklist";
import { useCan } from "@/components/shell/ModeContext";
import { pushQuery } from "@/components/ui/CategoryBoxes";
import { Checkbox } from "@/components/ui/Checkbox";
import { Icon } from "@/components/ui/Icon";
import { LocalTime } from "@/components/ui/LocalTime";
import { Nothing, Steps } from "@/components/ui/Steps";
import { toast } from "@/components/ui/Toaster";
import { useSame } from "@/components/ui/useSame";
import { FabChangedTag, useFabUpdate } from "@/components/versions/FabChanged";
import { costHint, makeDrawingsCost } from "@/config/callCosts";
import { CAD_STEPS, drawingNeed, partsByStep, setupMissing, waitedDays, type CadStep, type Missing } from "@/lib/cad/work";
import type { ReviewComment } from "@/lib/data/cadReview";
import { planPartUpdate, type PartChanges } from "@/lib/parts/changes";
import { isActive, quickStatus, statusOf, type CommentStatus } from "@/lib/reviews/status";
import { safeAction } from "@/lib/safeAction";
import { computeStatus, qaNext } from "@/lib/status";

// CAD work (plan/cad-work.md): the CAD Team's page, as Shop Fab's Work is the Build Team's. Every
// part waits at one step (comments, QA, changed after release, set up, draw, release) with one
// thing to do; done, it moves on by itself. It opens on the member's own system.

type System = { id: string; name: string; waiting: number };
type Props = {
  robotId: string;
  robotName: string;
  systems: System[];
  parts: CardPart[];
  comments: ReviewComment[];
  inventory: InventoryName[];
  me: { id: string; isAdmin: boolean; isMentor: boolean; systemId: string | null };
  canTick: boolean;
  canApprove: boolean;
};

const NAMES: Record<CadStep, string> = { comments: "Comments", qa: "QA", changed: "Changed", setup: "Set up", draw: "Drawings", release: "Release" };
const EMPTY: Record<CadStep, string> = {
  comments: "No comments are waiting.",
  qa: "Nothing is waiting for QA.",
  changed: "No released part changed since.",
  setup: "Every part has its type, machine and material.",
  draw: "Every part that needs a drawing has a checked one.",
  release: "Nothing is ready to release. Parts get here once they're set up and drawn.",
};

export function CadWork({ robotId, robotName, systems, parts: sent, comments, inventory: sentInventory, me, canTick, canApprove }: Props) {
  const router = useRouter();
  const parts = useSame(sent);
  const inventory = useSame(sentInventory);
  const bom = useMemo(() => ({ inventory, isAdmin: me.isAdmin, robotId }), [inventory, me.isAdmin, robotId]);
  const [shown, addOptimistic] = useOptimistic(parts, (state, { ids, changes }: { ids: string[]; changes: PartChanges }) =>
    state.map((p) => (ids.includes(p.id) ? { ...p, ...planPartUpdate(p, changes, "ui").set } : p)),
  );
  const [busy, startTransition] = useTransition();
  const savePart = usePartSave();
  const save = (ids: string[], changes: PartChanges, done?: string) =>
    startTransition(async () => {
      addOptimistic({ ids, changes });
      const r = await savePart(ids, changes);
      if (r.error) toast(r.error, true);
      else if (done) toast(done);
    });

  // The member's own system first; "all" and any other are one tap away, kept in the address.
  const query = useSearchParams();
  const own = systems.some((s) => s.id === me.systemId) ? me.systemId : null;
  const askedSystem = query.get("system");
  const system = askedSystem === "all" ? null : systems.some((s) => s.id === askedSystem) ? askedSystem : own;
  const inSystem = (id: string | null) => !system || id === system;

  // A mentor is asked about the ones to check; the CAD Team works the open ones.
  const mine = comments.filter((c) => inSystem(c.systemId));
  const toCheck = canApprove ? mine.filter((c) => c.state === "to_check") : [];
  const open = mine.filter((c) => isActive(c.state));
  const by = useMemo(() => partsByStep(shown.filter((p) => !system || p.systemId === system)), [shown, system]);
  const counts: Record<CadStep, number> = { comments: open.length + toCheck.length, qa: by.qa.length, changed: by.changed.length, setup: by.setup.length, draw: by.draw.length, release: by.release.length };
  const asked = query.get("step");
  const step: CadStep = (CAD_STEPS as readonly string[]).includes(asked ?? "") ? (asked as CadStep) : (CAD_STEPS.find((s) => counts[s]) ?? "setup");
  const waiting = systems.filter((s) => s.waiting > 0 && inSystem(s.id));
  const showSystem = !system;

  return (
    <BomProvider value={bom}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div translate="no" className="text-xs font-semibold tracking-wide text-subtle uppercase">
              {robotName}
            </div>
            <h1 className="display text-3xl text-accent">CAD work</h1>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            <select value={system ?? "all"} onChange={(e) => pushQuery({ system: e.target.value })} aria-label="System" className="input min-h-11 w-auto max-w-[11rem] text-base font-semibold">
              <option value="all">
                All systems
              </option>
              {systems.map((s) => (
                <option translate="no" key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Link href={`/robots/${robotId}/cad-review${system ? `?system=${system}` : ""}`} className="btn min-h-11 text-base">
              <Icon name="cube" />
              3D
            </Link>
          </div>
        </div>

        {waiting.length > 0 && (
          <ul className="space-y-2">
            {waiting.map((s) => (
              <li key={s.id}>
                <Link href={`/robots/${robotId}/systems/${s.id}`} className="press flex min-h-12 items-center gap-3 rounded-xl border border-amber-500/60 bg-amber-500/10 px-4 text-base font-semibold">
                  <span className="min-w-0 flex-1">
                    <span translate="no">{s.name}</span>
                    <span className="block text-sm font-normal text-muted">{s.waiting === 1 ? "1 change from Onshape to commit" : `${s.waiting} changes from Onshape to commit`}</span>
                  </span>
                  <Icon name="chevron" className="h-5 w-5 shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}

        <Steps fit label="CAD steps" steps={CAD_STEPS.map((s) => ({ id: s, name: NAMES[s], n: counts[s] }))} value={step} onPick={(s) => pushQuery({ step: s })} />

        {!counts[step] && <Nothing>{EMPTY[step]}</Nothing>}
        {step === "comments" && counts.comments > 0 && (
          <>
            <CommentList title="To approve" list={toCheck} robotId={robotId} me={me} canTick={canTick} canApprove={canApprove} />
            <CommentList title="To fix" list={open} robotId={robotId} me={me} canTick={canTick} canApprove={canApprove} />
          </>
        )}
        {step === "qa" && counts.qa > 0 && <QaStep parts={by.qa} showSystem={showSystem} save={save} />}
        {step === "changed" && counts.changed > 0 && (
          <List>
            {by.changed.map((p) => (
              <Row key={p.id} part={p} save={save} showSystem={showSystem} tags={<FabChangedTag part={p} size="sm" />} action={<TakeChange part={p} />} />
            ))}
          </List>
        )}
        {step === "setup" && counts.setup > 0 && <SetupStep parts={by.setup} showSystem={showSystem} save={save} busy={busy} />}
        {step === "draw" && counts.draw > 0 && <DrawStep parts={by.draw} showSystem={showSystem} save={save} refresh={() => router.refresh()} />}
        {step === "release" && counts.release > 0 && <ReleaseStep parts={by.release} showSystem={showSystem} save={save} busy={busy} />}
      </div>
    </BomProvider>
  );
}

type Save = (ids: string[], changes: PartChanges, done?: string) => void;

const List = ({ children }: { children: React.ReactNode }) => <ul className="grid grid-cols-1 gap-2 xl:grid-cols-2">{children}</ul>;

// One part: its picture and name (a tap opens its window), what it misses, and the step's button.
function Row({ part, save, showSystem, line, tags, check, action, children }: { part: CardPart; save: Save; showSystem: boolean; line?: React.ReactNode; tags?: React.ReactNode; check?: { on: boolean; set: () => void }; action?: React.ReactNode; children?: React.ReactNode }) {
  const openWindow = usePartDetails(part, (changes) => save([part.id], changes));
  const back = computeStatus(part) === "Secondary Production";
  return (
    <li className="min-w-0 rounded-2xl border border-line-strong bg-surface p-3">
      <div className="flex items-center gap-3">
        {check && (
          <span className="-mr-5">
            <Checkbox checked={check.on} onChange={check.set} label={`Pick ${partTitle(part)}`} />
          </span>
        )}
        <button type="button" onClick={openWindow} className="press flex min-w-0 flex-1 items-center gap-3 text-left">
          <Thumbs parts={[part]} className="h-16 w-16" />
          <span className="min-w-0 flex-1 space-y-0.5">
            <span translate="no" dir="auto" className="line-clamp-2 text-base leading-snug font-bold">
              {partTitle(part)}
            </span>
            <span className="block text-sm text-muted">
              {showSystem && <span translate="no">{part.systemName}</span>}
              {showSystem && line && " · "}
              <span>{line}</span>
            </span>
          </span>
        </button>
        {action}
      </div>
      {(tags || back) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5 empty:hidden">
          {back && <Tag tone="orange">Sent back by QA</Tag>}
          {tags}
        </div>
      )}
      {back && part.note && (
        <p translate="no" dir="auto" className="mt-1 text-sm text-fg-2">
          {part.note}
        </p>
      )}
      {children}
    </li>
  );
}

// ---------- Comments ----------

function CommentList({ title, list, robotId, me, canTick, canApprove }: { title: string; list: ReviewComment[]; robotId: string; me: Props["me"]; canTick: boolean; canApprove: boolean }) {
  const [busy, start] = useTransition();
  if (!list.length) return null;
  const move = (c: ReviewComment, to: CommentStatus) =>
    start(async () => {
      const r = await safeAction(() => setReviewCommentStatus(c.id, to));
      if (r.error) toast(r.error, true);
    });
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">
        {title} <span className="font-mono font-semibold text-muted tabular-nums">{list.length}</span>
      </h2>
      <ul className="grid grid-cols-1 gap-2 xl:grid-cols-2">
        {list.map((c) => {
          const who = { team: canTick, approver: canApprove, author: c.authorId === me.id };
          const next = c.state === "to_check" && canApprove ? "done" : quickStatus(c.state, who);
          const s = statusOf(c.state);
          return (
            <li key={c.id} className="space-y-2 rounded-2xl border border-line-strong bg-surface p-3">
              <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                <span className="font-semibold text-fg-2">{s.label}</span>
                {c.onItBy && c.state === "on_it" && <span translate="no">{c.onItBy}</span>}
                <span className="ml-auto">
                  <span translate="no">{c.author}</span>, <LocalTime at={c.createdAt} />
                </span>
              </div>
              <p translate="no" dir="auto" className="text-base whitespace-pre-wrap">
                {c.body}
              </p>
              {(c.partName || c.systemName) && (
                <div className="flex flex-wrap gap-1.5">
                  {c.systemName && <Tag data>{c.systemName}</Tag>}
                  {c.partName && (
                    <Tag tone="mine" data>
                      {c.partName}
                    </Tag>
                  )}
                </div>
              )}
              <div className="flex justify-end gap-2">
                <Link href={`/robots/${robotId}/cad-review?${c.systemId ? `system=${c.systemId}&` : ""}comment=${c.id}`} className="btn min-h-11 px-4 text-base">
                  <Icon name="cube" />
                  Show in 3D
                </Link>
                {next && (
                  <button type="button" disabled={busy} onClick={() => move(c, next)} className="btn-primary min-h-11 px-4 text-base">
                    {next === "on_it" ? "I'm on it" : c.state === "to_check" ? "Approve" : "Done"}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// ---------- QA ----------

// The oldest first. After one is checked its window gives way to the next, so a tray of parts is
// one sitting.
function QaStep({ parts, showSystem, save }: { parts: CardPart[]; showSystem: boolean; save: Save }) {
  const review = useCan("review");
  const [now] = useState(() => Date.now());
  const [checking, setChecking] = useState<CardPart | null>(null);
  const [done, setDone] = useState<Set<string>>(() => new Set());
  return (
    <>
      <List>
        {parts.map((p) => {
          const days = waitedDays(p, now);
          return (
            <Row
              key={p.id}
              part={p}
              save={save}
              showSystem={showSystem}
              line={<>{`×${p.quantity}`}{days > 0 && <> · <span>{days === 1 ? "waiting 1 day" : `waiting ${days} days`}</span></>}</>}
              action={
                review && (
                  <button type="button" onClick={() => setChecking(p)} className="btn-primary min-h-11 px-4 text-base">
                    Check
                  </button>
                )
              }
            />
          );
        })}
      </List>
      {checking && (
        <QaChecklist
          key={checking.id}
          part={checking}
          checkTo={qaNext(checking)}
          onClose={() => setChecking(null)}
          onDone={() => {
            const gone = new Set(done).add(checking.id);
            setDone(gone);
            setChecking(parts.find((p) => !gone.has(p.id)) ?? null);
          }}
        />
      )}
    </>
  );
}

// ---------- Changed after release ----------

function TakeChange({ part }: { part: CardPart }) {
  const { update, pending, can } = useFabUpdate(part.id);
  if (!can) return null;
  return (
    <button type="button" disabled={pending} onClick={() => update()} title="The shop makes the part's latest version from now on; its status stays" className="btn-primary min-h-11 px-3 text-base whitespace-nowrap">
      Send to shop
    </button>
  );
}

// ---------- Set up ----------

const MISSING: Record<Missing, string> = { type: "No type", item: "No inventory item", machine: "No machine", material: "No material", suggested: "Suggested" };
const FIELD = "min-h-11 max-w-full rounded-lg border border-line-strong bg-raised px-3 text-base font-semibold";

function SetupStep({ parts, showSystem, save, busy }: { parts: CardPart[]; showSystem: boolean; save: Save; busy: boolean }) {
  const classify = useCan("classify");
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [suggesting, start] = useTransition();
  // A part that got everything leaves the list, and the picks with it.
  const chosen = parts.filter((p) => picked.has(p.id));
  const blank = parts.filter((p) => !p.review && !p.isManual);
  const suggest = () =>
    start(async () => {
      const r = await safeAction(() => suggestParts(blank.map((p) => p.id)));
      toast(r.error ?? r.message ?? "Suggested. Check each one.", !!r.error);
      router.refresh();
    });
  const suggested = parts.filter((p) => p.review);
  const toFill = parts.filter((p) => !p.review);
  const row = (p: CardPart) => {
          const missing = setupMissing(p).filter((m) => m !== "suggested" && m !== "type");
          const one = (changes: PartChanges) => save([p.id], changes);
          // Bought or made comes first; the rest shows once it's known (or already set).
          const cots = p.classification === "cots" || (p.classification === "undefined" && !p.process1 && !p.material);
          return (
            <Row
              key={p.id}
              part={p}
              save={save}
              showSystem={showSystem}
              line={`×${p.quantity}`}
              check={classify ? { on: picked.has(p.id), set: () => setPicked((s) => { const next = new Set(s); if (!next.delete(p.id)) next.add(p.id); return next; }) } : undefined}
              action={<CardSuggest part={p} variant="row" />}
              tags={
                missing.length > 0 &&
                missing.map((m) => (
                  <Tag key={m} tone="orange">
                    {MISSING[m]}
                  </Tag>
                ))
              }
            >
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {p.classification === "undefined" && classify ? (
                  <>
                    <button type="button" onClick={() => one({ classification: "inhouse" })} className="btn min-h-11 px-4 text-base">
                      We make it
                    </button>
                    <button type="button" onClick={() => one({ classification: "cots" })} className="btn min-h-11 px-4 text-base">
                      We buy it
                    </button>
                  </>
                ) : (
                  <TypeField part={p} save={one} badge />
                )}
                {!cots &&
                  slotsOf(p)
                    .filter((s) => s.n === 1 || s.machine)
                    .map((s) => <MachineField key={s.n} part={p} save={one} slot={s} placeholder="Machine" className={FIELD} />)}
                {!cots && p.process1 && <AddProcessField part={p} save={one} className={FIELD} label="+ Then" />}
                {!cots && <MaterialField part={p} save={one} placeholder="Material" className={FIELD} />}
                {p.classification === "cots" && !p.inventoryItemId && p.shelfSuggestion && (
                  <button type="button" onClick={() => one({ inventoryItemId: p.shelfSuggestion!.itemId })} className="btn min-h-11 max-w-full text-base">
                    <Icon name="link" />
                    <span className="truncate">
                      Link to <span translate="no">{p.shelfSuggestion.itemName}</span>
                    </span>
                  </button>
                )}
                {p.classification === "cots" && !p.inventoryItemId && !p.shelfSuggestion && <p className="text-sm text-muted">Tap the part to link it or add it to Inventory.</p>}
              </div>
            </Row>
          );
  };
  return (
    <div className={`space-y-5 ${chosen.length ? "pb-28" : ""}`}>
      {classify && blank.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={suggesting} onClick={suggest} className="btn min-h-11 px-4 text-base">
            <Icon name="spark" />
            {suggesting ? "Suggesting…" : `Suggest for all ${blank.length}`}
          </button>
          <p className="text-sm text-muted">Fills in what the part&apos;s shape and name tell. You check each one.</p>
        </div>
      )}
      {suggested.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">
            Is this right? <span className="font-mono font-semibold text-muted tabular-nums">{suggested.length}</span>
          </h2>
          <p className="text-sm text-muted">Filled in by a suggestion. ✓ keeps it, ✕ puts the old values back.</p>
          <List>{suggested.map(row)}</List>
        </section>
      )}
      {toFill.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">
            Fill in <span className="font-mono font-semibold text-muted tabular-nums">{toFill.length}</span>
          </h2>
          <List>{toFill.map(row)}</List>
        </section>
      )}
      {chosen.length > 0 && (
        <BulkEditBar
          count={chosen.length}
          total={parts.length}
          onApply={(changes) => save(chosen.map((p) => p.id), changes)}
          onSelectAll={() => setPicked(new Set(parts.map((p) => p.id)))}
          onDone={() => setPicked(new Set())}
        />
      )}
      {busy && <span className="sr-only">Saving…</span>}
    </div>
  );
}

// ---------- Draw ----------

function DrawStep({ parts, showSystem, save, refresh }: { parts: CardPart[]; showSystem: boolean; save: Save; refresh: () => void }) {
  const draw = useCan("draw");
  const [open, setOpen] = useState<string | null>(null);
  const [making, setMaking] = useState<Set<string>>(() => new Set());
  const none = parts.filter((p) => drawingNeed(p) !== "check");
  // One system at a time, as the server makes them.
  const make = async (list: CardPart[], thenOpen?: string) => {
    setMaking(new Set(list.map((p) => p.id)));
    try {
      let made = 0;
      const skipped: string[] = [];
      for (const systemId of new Set(list.map((p) => p.systemId))) {
        const r = await makeSystemDrawings(systemId, list.filter((p) => p.systemId === systemId).map((p) => p.id));
        made += r.made.size;
        for (const [id, why] of r.skipped) skipped.push(`${partTitle(list.find((p) => p.id === id) ?? { displayName: null, onshapeName: null })}: ${why}`);
      }
      refresh();
      if (skipped.length) toast(skipped.length === 1 ? skipped[0] : `${skipped.length} couldn't be drawn. ${skipped[0]}`, true);
      else if (thenOpen) setOpen(thenOpen);
      else toast(made === 1 ? "1 drawing made. Check it." : `${made} drawings made. Check each one.`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setMaking(new Set());
    }
  };
  return (
    <div className="space-y-3">
      {draw && none.length > 1 && (
        <button type="button" disabled={making.size > 0} onClick={() => make(none)} className="btn min-h-11 px-4 text-base" {...costHint(makeDrawingsCost(none.length))}>
          <Icon name="drawing" />
          {making.size > 1 ? "Making drawings…" : `Make all ${none.length} drawings`}
        </button>
      )}
      <List>
        {parts.map((p) => {
          const need = drawingNeed(p)!;
          const left = p.drawingChecksLeft;
          return (
            <Row
              key={p.id}
              part={p}
              save={save}
              showSystem={showSystem}
              line={need === "none" ? "No drawing yet" : need === "old" ? "The part changed since its drawing" : left ? (left === 1 ? "1 line to check" : `${left} lines to check`) : "Drawing not checked yet"}
              action={
                draw && (
                  <button type="button" disabled={making.size > 0} onClick={() => (need === "check" ? setOpen(p.id) : make([p], p.id))} className="btn-primary min-h-11 px-4 text-base whitespace-nowrap" {...(need === "check" ? {} : costHint(makeDrawingsCost(1)))}>
                    {making.has(p.id) ? "Making…" : need === "none" ? "Make drawing" : need === "old" ? "Update" : "Check"}
                  </button>
                )
              }
            />
          );
        })}
      </List>
      {open && (
        <LazyDrawingEditor
          partId={open}
          onClose={() => {
            setOpen(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

// ---------- Release ----------

function ReleaseStep({ parts, showSystem, save, busy }: { parts: CardPart[]; showSystem: boolean; save: Save; busy: boolean }) {
  const classify = useCan("classify");
  const [left, setLeft] = useState<Set<string>>(() => new Set()); // unticked
  const [confirming, setConfirming] = useState(false);
  const picked = parts.filter((p) => !left.has(p.id));
  const toggle = (id: string) =>
    setLeft((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <div className="space-y-3">
      <List>
        {parts.map((p) => (
          <Row key={p.id} part={p} save={save} showSystem={showSystem} line={[`×${p.quantity}`, p.classification === "cots" ? "Bought" : p.material].filter(Boolean).join(" · ")} check={classify ? { on: !left.has(p.id), set: () => toggle(p.id) } : undefined} />
        ))}
      </List>
      {classify && (
        <div className="sticky bottom-3 z-30">
          <button type="button" disabled={busy || !picked.length} onClick={() => setConfirming(true)} className="btn-primary min-h-14 w-full justify-center rounded-2xl text-lg font-bold shadow-lg sm:w-auto sm:px-10">
            {picked.length === 1 ? "Release 1 part" : `Release ${picked.length} parts`}
          </button>
        </div>
      )}
      {confirming && (
        <ReleaseChecklist
          count={picked.length}
          parts={picked}
          bar
          onRemove={(id) => {
            if (picked.length === 1) setConfirming(false);
            toggle(id);
          }}
          onClose={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            save(picked.map((p) => p.id), { status: "Released" }, picked.length === 1 ? "Released." : `${picked.length} parts released.`);
          }}
        />
      )}
    </div>
  );
}
