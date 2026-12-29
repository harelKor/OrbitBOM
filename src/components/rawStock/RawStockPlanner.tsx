"use client";

import { statusText } from "@/config/statuses";
import { useMemo, useState, useTransition } from "react";
import { orderRawStock, setRawStockSize } from "@/app/(app)/robots/[robotId]/inventory/actions";
import { Dialog } from "@/components/Dialog";
import { openPartWindow } from "@/components/bom/PartDetailsHost";
import { useInventoryPopup } from "@/components/inventory/InventoryPopup";
import { StepButton } from "@/components/ui/Stepper";
import { toast } from "@/components/ui/Toaster";
import { placePoint, type Pt } from "@/lib/fab/layout";
import { parseCustomSize, planGroup, sizeLabel, toOrder, type RawGroup, type RawPart, type RawPlan, type Uncounted } from "@/lib/fab/rawStock";
import { useFlatOutlines, type Flat } from "./useFlatOutlines";
import { safeAction } from "@/lib/safeAction";

// The robot's Raw stock planner (Harel, 2026-11-07): a card per stock group with the pieces to order
// once the shelf and what's on order are used (Harel, 2026-12-24), its layout and an Order button.
// It opens a window where the piece size can be switched and the count follows. Parts are coloured
// by their status. `withId`: the season's other robot, when both are shown.
export function RawStockPlanner({ robotId, withId, groups, uncounted, canEdit }: { robotId: string; withId?: string; groups: RawGroup[]; uncounted: Uncounted[]; canEdit: boolean }) {
  const [sizes, setSizes] = useState<Record<string, string>>(() => Object.fromEntries(groups.map((g) => [g.key, g.size])));
  const [extra, setExtra] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  // The plate parts' real outlines, loaded after the page shows.
  const flats = useFlatOutlines(robotId, withId);
  // Every group's layout, worked out here in the browser (the server never nests).
  const plans = useMemo(() => new Map(groups.map((g) => [g.key, planGroup(g, sizes[g.key] ?? g.size, flats)])), [groups, sizes, flats]);

  const choose = (g: RawGroup, size: string) => {
    setSizes((s) => ({ ...s, [g.key]: size }));
    if (!g.sizes.some((s) => s.size === size)) setExtra((e) => ({ ...e, [g.key]: [...new Set([...(e[g.key] ?? []), size])] }));
    if (!canEdit) return;
    startTransition(async () => {
      const res = await safeAction(() => setRawStockSize(robotId, g.key, size));
      setError(res.error ?? null);
    });
  };

  if (!groups.length && !uncounted.length)
    return (
      <div className="panel p-6 text-sm text-muted">
        No plate, tube or box tube parts yet. Set a part&apos;s material to a Raw Stock item (or give it a material) and they show here.
      </div>
    );

  // What needs ordering first, then what the shelf covers, then what's all cut.
  const rank = (g: RawGroup) => (toOrder(g, plans.get(g.key)!, sizes[g.key] ?? g.size).count ? 0 : plans.get(g.key)!.copies ? 1 : 2);
  const sorted = [...groups].sort((a, b) => rank(a) - rank(b));
  const current = groups.find((g) => g.key === open) ?? null;
  return (
    <>
      <NotCounted parts={uncounted} />
      <div className="card-grid" style={{ "--card-min": "260px" } as React.CSSProperties}>
        {sorted.map((g) => {
          const plan = plans.get(g.key)!;
          const size = sizes[g.key] ?? g.size;
          const order = toOrder(g, plan, size);
          return (
            <div key={g.key} className="card-interactive flex flex-col">
              <button type="button" onClick={() => setOpen(g.key)} className="flex flex-1 flex-col gap-3 p-3 text-left">
                <Thumbnail group={g} plan={plan} flats={flats} />
                <div className="flex w-full items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div translate={g.itemId ? "no" : undefined} className="line-clamp-2 leading-snug font-semibold" title={g.title}>
                      {g.title}
                    </div>
                    <div className="truncate text-[0.6875rem] text-muted">
                      <span>{g.subtitle}</span> · {sizeLabel(size)}
                    </div>
                  </div>
                  <Headline group={g} plan={plan} count={order.count} />
                </div>
                <Sources group={g} plan={plan} forSeason={order.forSeason} />
                <Warnings group={g} plan={plan} />
              </button>
              {canEdit && order.count > 0 && <OrderRow key={`${order.count}|${g.onOrder}`} group={g} size={size} count={order.count} />}
            </div>
          );
        })}
      </div>
      {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      {current && (
        <PlannerWindow
          group={current}
          plan={plans.get(current.key)!}
          size={sizes[current.key] ?? current.size}
          extra={extra[current.key] ?? []}
          flats={flats}
          onSize={(s) => choose(current, s)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

// Parts that need stock but can't be counted: the numbers below are without them.
function NotCounted({ parts }: { parts: Uncounted[] }) {
  if (!parts.length) return null;
  return (
    <details className="group/not mb-3 rounded-lg border border-amber-500/40 bg-amber-500/5 text-sm">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 font-semibold text-amber-600 select-none [&::-webkit-details-marker]:hidden">
        <span className="transition-transform group-open/not:rotate-90">›</span>
        <span>{parts.length === 1 ? "1 part isn't counted" : `${parts.length} parts aren't counted`}</span>
      </summary>
      <ul className="max-h-80 divide-y divide-line overflow-y-auto border-t border-line">
        {parts.map((p) => (
          <li key={p.partId}>
            <button type="button" onClick={() => void openPartWindow(p.partId)} className="flex min-h-10 w-full flex-wrap items-center gap-x-3 px-3 py-1.5 text-left hover:bg-raised active:scale-[0.98]">
              <PartName part={p} />
              <span className="text-xs text-muted">{p.reason}</span>
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

function PartName({ part }: { part: Pick<RawPart, "name" | "systemName" | "robotName"> }) {
  return (
    <span translate="no" className="min-w-0 flex-1 truncate">
      <span className="text-muted">
        {part.robotName && `${part.robotName} › `}
        {part.systemName} ›{" "}
      </span>
      <span className="font-medium">{part.name}</span>
    </span>
  );
}

// The card's one number: how many pieces to order, or that nothing is. With a part that couldn't be
// laid out it stays a number: "Enough" would be a promise.
function Headline({ group, plan, count }: { group: RawGroup; plan: RawPlan; count: number }) {
  if (!count && !plan.tooBig.length && !group.missing.length) return <div className="shrink-0 pt-0.5 text-sm font-semibold text-emerald-600">{plan.copies ? "Enough" : "All cut"}</div>;
  return (
    <div className="shrink-0 text-right text-accent">
      <div className="font-mono text-2xl leading-none font-semibold tabular-nums">{count}</div>
      <div className="text-[0.625rem] font-semibold tracking-wide uppercase">to order</div>
    </div>
  );
}

// Where the parts' other pieces come from.
function Sources({ group, plan, forSeason }: { group: RawGroup; plan: RawPlan; forSeason: boolean }) {
  return (
    <div className="space-y-0.5 text-xs text-muted tabular-nums">
      <div className="flex flex-wrap gap-x-3">
        {plan.copies > 0 && (group.full || plan.fromShelf > 0) && <span>{`${plan.fromShelf} from the shelf`}</span>}
        {group.onOrder > 0 && <span className="text-violet-600 dark:text-violet-300">{`${group.onOrder} on order`}</span>}
      </div>
      {forSeason && <div>Needed for Season asks for more than the parts.</div>}
    </div>
  );
}

// Orders the count, or a bit more. An order adds full pieces of the item's own size to the shelf, so
// only that size can be ordered here.
function OrderRow({ group, size, count }: { group: RawGroup; size: string; count: number }) {
  const { openItem } = useInventoryPopup();
  const [n, setN] = useState(count);
  const [pending, startTransition] = useTransition();
  const row = "flex min-h-13 items-center gap-2 border-t border-line px-3 py-2";
  if (!group.itemId) return null;
  if (!group.full)
    return (
      <div className={row}>
        <button type="button" onClick={() => openItem(group.itemId!)} className="btn press text-xs">
          Set its size to order it
        </button>
      </div>
    );
  if (size !== group.full) return <div className={`${row} text-xs text-muted`}>{`To order, pick its own size, ${sizeLabel(group.full)}`}</div>;
  return (
    <div className={row}>
      <StepButton step={-1} quiet disabled={pending || n <= 1} onClick={() => setN(n - 1)} />
      <span className="min-w-6 text-center font-mono font-semibold tabular-nums">{n}</span>
      <StepButton step={1} quiet disabled={pending} onClick={() => setN(n + 1)} />
      <button
        type="button"
        className="btn-primary press ml-auto text-xs"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const res = await safeAction(() => orderRawStock(group.itemId!, n, group.onOrder));
            toast(res.error ?? res.message ?? "", !!res.error);
          })
        }
      >
        {pending ? "Ordering…" : `Order ${n}`}
      </button>
    </div>
  );
}

function Warnings({ group, plan }: { group: RawGroup; plan: RawPlan }) {
  if (!plan.tooBig.length && !group.missing.length) return null;
  return (
    <div className="space-y-0.5 text-[0.6875rem] text-amber-600">
      {plan.tooBig.length > 0 && <div>{plan.tooBig.length === 1 ? "1 part is bigger than the piece" : `${plan.tooBig.length} parts are bigger than the piece`}</div>}
      {group.missing.length > 0 && <div>{group.missing.length === 1 ? "1 part has no size" : `${group.missing.length} parts have no size`}</div>}
    </div>
  );
}

// The card's picture: the first pieces as they're laid out, each cropped to where its parts are
// so they fill the picture (Harel, 2026-11-07).
function Thumbnail({ group, plan, flats }: { group: RawGroup; plan: RawPlan; flats: Map<string, Flat> }) {
  const byId = useMemo(() => new Map(group.parts.map((p) => [p.partId, p])), [group.parts]);
  if (!plan.pieces.length) return <div className="flex h-28 w-full items-center justify-center rounded-lg bg-raised text-xs text-subtle">Nothing to lay out</div>;
  if (group.kind === "length") {
    const shown = plan.pieces.slice(0, 6);
    return (
      <div className="flex h-28 w-full flex-col justify-center gap-1.5 rounded-lg bg-raised p-2">
        {shown.map((piece, i) => (
          <LengthBar key={i} plan={plan} piece={piece} byId={byId} thin />
        ))}
        {plan.pieces.length > shown.length && <div className="text-right text-[0.625rem] text-subtle">+{plan.pieces.length - shown.length} more</div>}
      </div>
    );
  }
  const shown = plan.pieces.slice(0, 4);
  return (
    <div className="flex h-28 w-full items-center justify-center gap-2 rounded-lg bg-raised p-2">
      {shown.map((piece, i) => (
        <PlateSheet key={i} piece={piece} byId={byId} flats={flats} crop className="h-full min-w-0 flex-1" />
      ))}
      {plan.pieces.length > shown.length && <span className="shrink-0 text-[0.625rem] text-subtle">+{plan.pieces.length - shown.length}</span>}
    </div>
  );
}

type Piece = RawPlan["pieces"][number];
const FROM = { shelf: "Shelf", order: "On order", new: "To order" };

const loopPath = (loop: Pt[], place: { x: number; y: number; rotation: number }) =>
  loop
    .map((pt, i) => {
      const [x, y] = placePoint(pt, place);
      return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ") + "Z";

// One piece with its parts: their real outlines where the 3D shape is loaded, else their boxes.
// `crop`: only the area of the piece the parts take (thumbnails). `onPart`: a click on a part.
function PlateSheet({
  piece,
  byId,
  flats,
  className = "",
  labels = false,
  crop = false,
  onPart,
}: {
  piece: Piece;
  byId: Map<string, RawPart>;
  flats: Map<string, Flat>;
  className?: string;
  labels?: boolean;
  crop?: boolean;
  onPart?: (partId: string) => void;
}) {
  const { w: W, h: H } = piece;
  let view = [0, 0, W, H];
  if (crop && piece.items.length) {
    const pad = Math.max(W, H) * 0.02;
    const x0 = Math.max(0, Math.min(...piece.items.map((i) => i.x)) - pad);
    const y0 = Math.max(0, Math.min(...piece.items.map((i) => i.y)) - pad);
    const x1 = Math.min(W, Math.max(...piece.items.map((i) => i.x + i.w)) + pad);
    const y1 = Math.min(H, Math.max(...piece.items.map((i) => i.y + i.h)) + pad);
    view = [x0, y0, x1 - x0, y1 - y0];
  }
  return (
    <svg viewBox={view.join(" ")} className={className} preserveAspectRatio="xMidYMid meet" role="img" aria-label={`${W}×${H} piece`}>
      <rect x={0} y={0} width={W} height={H} fill="var(--color-surface)" stroke="var(--color-line-strong)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
      {piece.items.map((it) => {
        const part = byId.get(it.partId);
        const flat = flats.get(it.partId);
        const look = { fill: part?.color ?? "#94a3b8", fillOpacity: 0.85, stroke: "rgba(0,0,0,0.5)", strokeWidth: 1, vectorEffect: "non-scaling-stroke" as const };
        const tip = `${part?.name ?? ""} · ${statusText(part?.status ?? "")} · ${Math.round(it.w)}×${Math.round(it.h)}`;
        return (
          <g key={`${it.partId}-${it.copy}`} onClick={onPart ? () => onPart(it.partId) : undefined} className={onPart ? "cursor-pointer hover:opacity-75" : undefined}>
            {flat && it.place ? (
              <path d={[flat.outline, ...flat.holes].map((l) => loopPath(l, it.place!)).join(" ")} fillRule="evenodd" {...look}>
                <title>{tip}</title>
              </path>
            ) : (
              <rect x={it.x} y={it.y} width={it.w} height={it.h} rx={Math.min(it.w, it.h) * 0.04} {...look}>
                <title>{tip}</title>
              </rect>
            )}
            {labels && it.w > W * 0.12 && it.h > H * 0.06 && (
              <text x={it.x + it.w / 2} y={it.y + it.h / 2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(it.h * 0.3, W * 0.025)} fill="#0b0f17" pointerEvents="none">
                {part?.name.slice(0, 18)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function LengthBar({ plan, piece, byId, thin = false, onPart }: { plan: RawPlan; piece: Piece; byId: Map<string, RawPart>; thin?: boolean; onPart?: (partId: string) => void }) {
  const L = piece.w || 1;
  // An offcut is drawn as long as it is beside the longest piece.
  const longest = Math.max(...plan.pieces.map((p) => p.w), 1);
  return (
    <div className={`relative overflow-hidden rounded-sm border border-line-strong bg-surface ${thin ? "h-3" : "h-9"}`} style={{ width: `${(L / longest) * 100}%` }}>
      {piece.items.map((it) => {
        const part = byId.get(it.partId);
        const style = { left: `${(it.x / L) * 100}%`, width: `${(it.w / L) * 100}%`, background: part?.color ?? "#94a3b8" };
        const title = `${part?.name ?? ""} · ${statusText(part?.status ?? "")} · ${Math.round(it.w)} mm`;
        const cls = "absolute inset-y-0 flex items-center justify-center overflow-hidden border-r border-black/40 text-[0.625rem] whitespace-nowrap text-[#0b0f17]";
        const label = !thin && it.w / L > 0.12 && <span className="truncate px-1">{part?.name}</span>;
        return onPart ? (
          <button key={`${it.partId}-${it.copy}`} type="button" title={title} onClick={() => onPart(it.partId)} className={`${cls} cursor-pointer hover:opacity-75`} style={style}>
            {label}
          </button>
        ) : (
          <div key={`${it.partId}-${it.copy}`} title={title} className={cls} style={style}>
            {label}
          </div>
        );
      })}
    </div>
  );
}

function PlannerWindow({ group, plan, size, extra, flats, onSize, onClose }: { group: RawGroup; plan: RawPlan; size: string; extra: string[]; flats: Map<string, Flat>; onSize: (s: string) => void; onClose: () => void }) {
  const [custom, setCustom] = useState("");
  const byId = useMemo(() => new Map(group.parts.map((p) => [p.partId, p])), [group.parts]);
  const choices = [...group.sizes, ...extra.filter((e) => !group.sizes.some((s) => s.size === e)).map((e) => ({ size: e, label: sizeLabel(e), onShelf: 0 }))];
  const typed = parseCustomSize(custom, group.kind);
  const statuses = [...new Map(group.parts.map((p) => [p.status, p.color])).entries()];
  const order = toOrder(group, plan, size);
  const openPart = (partId: string) => void openPartWindow(partId);
  return (
    <Dialog open onClose={onClose} title={group.title} width="w-[min(56rem,calc(100vw-1rem))]" sheet>
      <div className="space-y-4 p-5 max-sm:p-3">
        <div>
          <div className="mb-1.5 text-xs font-semibold text-muted">Stock piece</div>
          <div className="flex flex-wrap gap-1.5">
            {choices.map((c) => (
              <button
                key={c.size}
                type="button"
                onClick={() => onSize(c.size)}
                className={`press min-h-9 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${c.size === size ? "border-accent bg-accent/10 text-accent" : "border-line-strong text-fg-2"}`}
              >
                {c.label}
                {c.onShelf > 0 && <span className="ml-1 font-normal text-subtle">{`· ${c.onShelf} on shelf`}</span>}
              </button>
            ))}
            <form
              className="flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed) {
                  onSize(typed);
                  setCustom("");
                }
              }}
            >
              <input
                className="input h-9 w-32 text-xs"
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                placeholder={group.kind === "plate" ? "W×H mm" : "Length mm"}
                inputMode={group.kind === "plate" ? "text" : "numeric"}
                aria-label="Custom piece size"
              />
              <button type="submit" className="btn press h-9 text-xs" disabled={!typed}>
                Use
              </button>
            </form>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 max-sm:gap-2 sm:grid-cols-4">
          <Stat label="To order" value={String(order.count)} sub={`of ${sizeLabel(size)}`} />
          <Stat label="From the shelf" value={String(plan.fromShelf)} sub={group.onOrder > 0 ? `${group.onOrder} on order` : undefined} />
          <Stat label="Material used" value={pct(plan.usage)} />
          <Stat label="Already cut" value={pct(plan.total ? (plan.total - plan.copies) / plan.total : 0)} sub={`${plan.total - plan.copies}/${plan.total} copies`} />
        </div>
        {order.forSeason && <p className="text-xs text-muted">Needed for Season asks for more than the parts.</p>}

        {statuses.length > 0 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.6875rem] text-muted">
            {statuses.map(([s, color]) => (
              <span key={s} className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
                {statusText(s)}
              </span>
            ))}
          </div>
        )}

        <div className={group.kind === "plate" ? "grid gap-3 sm:grid-cols-2" : "space-y-2"}>
          {plan.pieces.map((piece, i) => (
            <div key={i} className="space-y-1">
              <div className="flex justify-between text-[0.6875rem] text-subtle">
                <span>
                  <span>{FROM[piece.from]}</span> · <span className="tabular-nums">{piece.h ? `${piece.h}×${piece.w}` : `${piece.w} mm`}</span>
                </span>
                <span className="tabular-nums">{`${pct(piece.used)} used`}</span>
              </div>
              {group.kind === "plate" ? (
                <PlateSheet piece={piece} byId={byId} flats={flats} className="w-full" labels onPart={openPart} />
              ) : (
                <LengthBar plan={plan} piece={piece} byId={byId} onPart={openPart} />
              )}
            </div>
          ))}
        </div>

        {(plan.tooBig.length > 0 || group.missing.length > 0) && (
          <div className="space-y-1 rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-xs">
            {plan.tooBig.map((id) => (
              <div key={id}>
                <button type="button" onClick={() => openPart(id)} className="font-semibold hover:text-accent">
                  {byId.get(id)?.name}
                </button>{" "}
                <span className="text-muted">doesn&apos;t fit on a {sizeLabel(size)} piece.</span>
              </div>
            ))}
            {group.missing.map((m) => (
              <div key={m.partId}>
                <button type="button" onClick={() => openPart(m.partId)} translate="no" className="font-semibold hover:text-accent">
                  {m.name}
                </button>{" "}
                <span className="text-muted">{m.reason}</span>
              </div>
            ))}
          </div>
        )}

        <details className="group/parts rounded-lg border border-line">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold select-none">
            <span className="text-muted transition-transform group-open/parts:rotate-90">›</span>
            Parts · {group.parts.length}
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {group.parts.map((p) => (
              <li key={p.partId}>
                <button type="button" onClick={() => openPart(p.partId)} className="flex min-h-10 w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-raised active:scale-[0.98]">
                  <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: p.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex">
                      <PartName part={p} />
                    </span>
                    {(p.forTwin > 0 || p.spares > 0 || p.approx) && (
                      <span className="flex flex-wrap gap-x-3 text-xs text-subtle">
                        {p.forTwin > 0 && <span>{`${p.forTwin} for Robot A`}</span>}
                        {p.spares > 0 && <span>{p.spares === 1 ? "1 spare" : `${p.spares} spares`}</span>}
                        {p.approx && <span>size from its bounding box</span>}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 text-xs text-subtle max-sm:hidden">{statusText(p.status)}</span>
                  <span className="shrink-0 font-mono text-xs text-muted tabular-nums">
                    {group.kind === "plate" ? `${Math.round(p.w)}×${Math.round(p.h)}` : `${Math.round(p.w)} mm`} {p.quantity ? `×${p.quantity}` : "✓"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </Dialog>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="panel p-3 max-sm:p-2">
      <div className="truncate text-[0.6875rem] font-semibold text-muted">{label}</div>
      <div className="display font-mono text-3xl text-accent tabular-nums max-sm:text-2xl">{value}</div>
      {sub && <div className="text-[0.625rem] text-subtle tabular-nums">{sub}</div>}
    </div>
  );
}
