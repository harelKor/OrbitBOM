// "Take it apart" (Harel, 2026-12-29): a member pulls parts off the finished system in 3D, and the list
// of what came off, turned round, is the assembly steps: the last thing off goes on first. This is that
// list and what can be done with it. Pure: the 3D's answers come from apartPlan.ts, the window is
// components/assembly/apart/, saving is apartSave.ts. Copies are items "<key>#<copy>" (copies.ts), in
// Onshape's axes, mm.
import { headOf, parseFastener } from "@/lib/inventory/fastener";
import { textOf } from "@/lib/naming/code";
import type { StepCamera } from "@/db/schema";
import { copyItem, itemCopy, itemKey } from "./copies";
import { emptyGuide, inTurn, MAX_SHOTS, newShot, SHOT_ASPECT, type ShotMove, type StepGuide, type StepShot, type V3 } from "./guide";

// Copies that left together, and their way: points outwards from their place. No way: it was there first.
export type TakeMove<C = string> = { copies: C[]; out: V3[] };
// One press: a part with the screws that held it (they left first).
export type Take = { id: string; moves: TakeMove[]; by: string[]; dir: V3 | null }; // by: what was in the way and it was taken all the same; dir: where the picture is taken from
export type Group = { id: string; title: string | null; takes: Take[]; sub: { name: string; column: Column } | null };
// In the order things came off. `fresh`: the next thing off starts a step.
export type Column = { groups: Group[]; fresh: boolean };

export const emptyColumn = (): Column => ({ groups: [], fresh: true });
export const copiesOfTake = (t: Take) => t.moves.flatMap((m) => m.copies);
export const copiesOfGroup = (g: Group) => g.takes.flatMap(copiesOfTake);
export const takenOf = (c: Column) => new Set(c.groups.flatMap(copiesOfGroup));
export const inOrder = (c: Column) => [...c.groups].reverse(); // as it is built

// ---------- Taking off and putting back ----------

const mainKey = (t: Take) => itemKey(t.moves.at(-1)?.copies[0] ?? "");

// `alone`: each part is a step of its own; more of the same part still join it.
export function takeOff(c: Column, t: Take, id: string, alone = false): Column {
  const last = c.groups.at(-1);
  const joins = last && !last.sub && (!c.fresh || (alone && last.takes.every((x) => mainKey(x) === mainKey(t))));
  return {
    groups: joins ? [...c.groups.slice(0, -1), { ...last, takes: [...last.takes, t] }] : [...c.groups, { id, title: null, takes: [t], sub: null }],
    fresh: alone,
  };
}
// A bunch that comes off whole: a step by itself, taken apart later in the same way.
export const takeSub = (c: Column, t: Take, id: string, name: string): Column => ({ groups: [...c.groups, { id, title: null, takes: [t], sub: { name, column: emptyColumn() } }], fresh: true });
export const newStep = (c: Column): Column => (c.groups.length && !c.fresh ? { ...c, fresh: true } : c);

// The last thing off goes back on.
export function putBack(c: Column): Column {
  const last = c.groups.at(-1);
  if (!last) return c;
  const takes = last.takes.slice(0, -1);
  return takes.length ? { groups: [...c.groups.slice(0, -1), { ...last, takes }], fresh: false } : { groups: c.groups.slice(0, -1), fresh: true };
}

// ---------- The list, by hand ----------

const at = (c: Column, id: string) => c.groups.findIndex((g) => g.id === id);
export const rename = (c: Column, id: string, title: string): Column => ({ ...c, groups: c.groups.map((g) => (g.id !== id ? g : g.sub ? { ...g, sub: { ...g.sub, name: title.trim() || g.sub.name } } : { ...g, title: title.trim() || null })) });

// The step built just before this one becomes part of it. Not a sub-assembly's.
export const canJoin = (c: Column, id: string) => {
  const i = at(c, id);
  return i >= 0 && i + 1 < c.groups.length && !c.groups[i].sub && !c.groups[i + 1].sub;
};
export function join(c: Column, id: string): Column {
  if (!canJoin(c, id)) return c;
  const i = at(c, id);
  const [a, b] = [c.groups[i], c.groups[i + 1]];
  return { ...c, groups: [...c.groups.slice(0, i), { ...a, title: a.title ?? b.title, takes: [...a.takes, ...b.takes] }, ...c.groups.slice(i + 2)] };
}
// Cut in two: the first `n` things off stay the later step.
export function split(c: Column, id: string, n: number, newId: string): Column {
  const i = at(c, id);
  const g = c.groups[i];
  if (!g || g.sub || n < 1 || n >= g.takes.length) return c;
  return { ...c, groups: [...c.groups.slice(0, i), { ...g, takes: g.takes.slice(0, n) }, { id: newId, title: null, takes: g.takes.slice(n), sub: null }, ...c.groups.slice(i + 1)] };
}
// Changes places with the step built just before it. Whether that can be built: apartPlan's `swap`.
export function swap(c: Column, id: string): Column {
  const i = at(c, id);
  if (i < 0 || i + 1 >= c.groups.length) return c;
  const groups = [...c.groups];
  [groups[i], groups[i + 1]] = [groups[i + 1], groups[i]];
  return { groups, fresh: true };
}

// One sub-assembly's own list, changed inside its system's.
export const changeSub = (c: Column, id: string, change: (own: Column) => Column): Column => ({ ...c, groups: c.groups.map((g) => (g.id === id && g.sub ? { ...g, sub: { ...g.sub, column: change(g.sub.column) } } : g)) });

// Where a take's picture is best taken from, known a moment after it.
export const setDir = (c: Column, take: string, dir: V3): Column => ({
  ...c,
  groups: c.groups.map((g) => ({ ...g, takes: g.takes.map((t) => (t.id === take ? { ...t, dir } : t)), sub: g.sub && { ...g.sub, column: setDir(g.sub.column, take, dir) } })),
});

// The ways of what is gone in one list and there in the other, in the order it left: what Undo brings back.
export function cameBack(was: Column, now: Column): TakeMove[] {
  const off = takenOf(now);
  return was.groups.flatMap((g) => g.takes.flatMap((t) => t.moves.map((m) => ({ ...m, copies: m.copies.filter((c) => !off.has(c)) })))).filter((m) => m.copies.length);
}

// Kept on the device for a while: what left CAD meanwhile, or is in a step now, is dropped.
export function stillThere(c: Column, offered: ReadonlySet<string>): Column {
  const groups = c.groups.flatMap((g): Group[] => {
    const takes = g.takes.flatMap((t): Take[] => {
      const moves = t.moves.map((m) => ({ ...m, copies: m.copies.filter((x) => offered.has(x)) })).filter((m) => m.copies.length);
      return moves.length ? [{ ...t, moves }] : [];
    });
    if (!takes.length) return [];
    const own = new Set(takes.flatMap(copiesOfTake));
    return [{ ...g, takes, sub: g.sub && { ...g.sub, column: stillThere(g.sub.column, own) } }];
  });
  return { groups, fresh: c.fresh || groups.at(-1)?.id !== c.groups.at(-1)?.id };
}

// What nothing holds any more after some parts came off: pieces that hung on to them and touch neither
// `base` (the parts of steps already written) nor, without any, the biggest piece left.
export function hanging(there: ReadonlySet<string>, touching: ReadonlyMap<string, readonly string[]>, base: ReadonlySet<string>, off: readonly string[]): string[] {
  const pieces: string[][] = [];
  const seen = new Set<string>();
  for (const c of there) {
    if (seen.has(c)) continue;
    const piece = [c];
    seen.add(c);
    for (let i = 0; i < piece.length; i++)
      for (const n of touching.get(piece[i]) ?? []) {
        if (!there.has(n) || seen.has(n)) continue;
        seen.add(n);
        piece.push(n);
      }
    pieces.push(piece);
  }
  const held = base.size ? pieces.filter((p) => p.some((c) => base.has(c))) : pieces.toSorted((a, b) => b.length - a.length).slice(0, 1);
  const near = new Set(off.flatMap((c) => touching.get(c) ?? []));
  return pieces.filter((p) => !held.includes(p) && p.some((c) => near.has(c))).flat();
}

// ---------- Names and tools ----------

export type Lang = "en" | "he";
const MOST_WORDS = 40;
const MOST_KINDS = 12;
// A part as a step's title calls it: a screw by its size, a made part by its words (or the end of its
// code), a bought one without what follows its name in the shop.
export function shortName(name: string, lang: Lang = "en"): string {
  const f = parseFastener(name);
  if (f?.thread) {
    const size = f.length ? `${f.thread}x${f.length}` : f.thread;
    if (f.kind === "screw") return size;
    if (f.kind === "nut") return lang === "he" ? `אום ${f.thread}` : `${f.thread} nut`;
    if (f.kind === "washer") return lang === "he" ? `דסקית ${f.thread}` : `${f.thread} washer`;
  }
  const words = textOf(name) || (/\d{3}-\d{2,3}[A-Z]{0,2}$/.exec(name.trim())?.[0] ?? name);
  const plain = words.split(/\s*[(,]/)[0].trim() || words;
  return plain.length <= MOST_WORDS ? plain : `${plain.slice(0, MOST_WORDS).replace(/\s+\S*$/, "")}…`;
}

// "4 × M5x16 and Bearing Plate"; with many kinds, the parts themselves and how many more.
export function titleOf(copies: readonly string[], nameOf: (copy: string) => string, lang: Lang = "en"): string {
  const kinds = new Map<string, { n: number; small: boolean }>();
  for (const c of copies) {
    const name = nameOf(c);
    const s = shortName(name, lang);
    const e = kinds.get(s) ?? { n: 0, small: isSmall(name) };
    e.n++;
    kinds.set(s, e);
  }
  const say = ([s, { n }]: [string, { n: number }]) => (n > 1 ? `${n} × ${s}` : s);
  const all = [...kinds];
  const small = all.filter(([, k]) => k.small);
  const parts = all.filter(([, k]) => !k.small);
  // A Hebrew letter stuck to a part's code turns the line round.
  const and = lang === "he" ? " + " : " and ";
  if (all.length <= 3) {
    const list = [...small, ...parts].map(say);
    return list.length > 1 ? `${list.slice(0, -1).join(", ")}${and}${list.at(-1)}` : (list[0] ?? "");
  }
  // Most of a system at once: no two parts say what it is.
  if (all.length > MOST_KINDS) return lang === "he" ? `${copies.length} חלקים יחד` : `${copies.length} parts together`;
  const first = [...parts, ...small].slice(0, 2);
  const more = all.length - first.length;
  return `${first.map(say).join(", ")}${lang === "he" ? ` ועוד ${more}` : ` and ${more} more`}`;
}
export const isSmall = (name: string) => ["screw", "nut", "washer"].includes(parseFastener(name)?.kind ?? "");

// The key a screw takes, by its thread and head; none when its name doesn't say the head.
const KEYS: Record<string, Record<string, string>> = {
  socket: { M2: "1.5", "M2.5": "2", M3: "2.5", M4: "3", M5: "4", M6: "5", M8: "6", M10: "8", "#4": "3/32", "#6": "7/64", "#8": "9/64", "#10": "5/32", "1/4": "3/16" },
  button: { M3: "2", M4: "2.5", M5: "3", M6: "4", M8: "5", "#6": "5/64", "#8": "3/32", "#10": "1/8", "1/4": "5/32" },
  flat: { M3: "2", M4: "2.5", M5: "3", M6: "4", M8: "5", "#6": "5/64", "#8": "3/32", "#10": "1/8", "1/4": "5/32" },
  low: { M3: "2", M4: "2.5", M5: "3", M6: "4", M8: "5" },
  set: { M3: "1.5", M4: "2", M5: "2.5", M6: "3", M8: "4", "#8": "5/64", "#10": "3/32", "1/4": "1/8" },
};
const WRENCH: Record<string, string> = { M3: "5.5", M4: "7", M5: "8", M6: "10", M8: "13", "#10": "3/8", "1/4": "7/16" };
export function toolFor(name: string): string | null {
  const f = parseFastener(name);
  if (!f?.thread) return null;
  const size = f.thread.split("-")[0];
  const say = (n: string | undefined, what: string) => (n ? (n.includes("/") ? `${n}" ${what}` : `${n} mm ${what}`) : null);
  if (f.kind === "nut") return say(WRENCH[size], "wrench");
  const head = f.head ?? headOf(name);
  if (f.kind !== "screw" || !head) return null;
  return head === "hex" ? say(WRENCH[size], "wrench") : say(KEYS[head]?.[size], "hex key");
}

// ---------- Turned round, into steps ----------

export type Box = { min: V3; max: V3 };
export type ApartStep = { kind: "step" | "sub"; name: string; title: string; partKeys: string[]; camera: StepCamera | null; guide: StepGuide; inner: ApartStep[] };
export type Turning = {
  all: ReadonlyMap<string, readonly string[]>; // every part's copies in the system (copiesIn)
  nameOf: (copy: string) => string;
  boxOf: (copy: string) => Box | undefined; // where a copy is
};

// Single copies back into their part, where every copy is among them.
export function fold(copies: readonly string[], all: Turning["all"]): string[] {
  const mine = new Set(copies);
  const whole = new Set([...new Set(copies.map(itemKey))].filter((k) => (all.get(k) ?? []).every((o) => mine.has(copyItem(k, o)))));
  return [...new Set(copies.map((c) => (whole.has(itemKey(c)) || !itemCopy(c) ? itemKey(c) : c)))];
}

const MOST_MOVES = 24; // in one picture; guide.ts keeps 30
const FROM: V3 = [0.6, -0.65, 0.47]; // where a picture is taken from when nobody was looking
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (v: V3): V3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// The camera for a picture: from `dir`, filled by the parts and most of the way they come. Kept in the
// viewer's frame, metres with Y up (guide.ts's projector reads it back).
export function cameraFor(dir: V3, points: readonly V3[]): StepCamera | null {
  if (!points.length) return null;
  const scene = ([x, y, z]: V3): V3 => [x, z, -y];
  let back = norm(scene(dir));
  if (1 - Math.abs(back[1]) < 1e-3) back = norm([0, Math.sign(back[1]), 0.05]);
  const right = norm([back[2], 0, -back[0]]);
  const up: V3 = [back[1] * right[2], back[2] * right[0] - back[0] * right[2], -back[1] * right[0]];
  const seen = points.map((p) => scene([p[0] / 1000, p[1] / 1000, p[2] / 1000])).map((p) => [dot(p, right), dot(p, up), dot(p, back)] as V3);
  const span = [0, 1, 2].map((i) => [Math.min(...seen.map((p) => p[i])), Math.max(...seen.map((p) => p[i]))]);
  const [x, y, z] = span.map(([lo, hi]) => (lo + hi) / 2);
  const half = Math.max((span[1][1] - span[1][0]) / 2, (span[0][1] - span[0][0]) / 2 / SHOT_ASPECT) * 1.35;
  const r = (n: number) => Math.round(n * 1e4) / 1e4 || 0;
  return { target: [0, 1, 2].map((i) => r(right[i] * x + up[i] * y + back[i] * z)) as V3, dir: back.map(r) as V3, half: r(Math.max(half, 0.05)), projection: "ortho" };
}
const corners = (b: Box): V3[] => [b.min[0], b.max[0]].flatMap((x) => [b.min[1], b.max[1]].flatMap((y) => [b.min[2], b.max[2]].map((z): V3 => [x, y, z])));

// A step's pictures: what came off last goes in first, a part before its screws. A new picture where it
// has to be looked at from another side.
function shotsFor(takes: readonly Take[], t: Turning): StepShot[] {
  type Pic = { dir: V3; moves: (TakeMove & { key: string })[]; still: string[] };
  const pics: Pic[] = [];
  for (const take of [...takes].reverse()) {
    const dir = take.dir ?? FROM;
    let pic = pics.at(-1);
    if (!pic || (dot(norm(pic.dir), norm(dir)) < 0.5 && pics.length < MAX_SHOTS)) pics.push((pic = { dir, moves: [], still: [] }));
    for (const m of [...take.moves].reverse()) {
      if (!m.out.length) {
        pic.still.push(...m.copies);
        continue;
      }
      const key = m.copies.every((c) => itemKey(c) === itemKey(m.copies[0])) ? itemKey(m.copies[0]) : "";
      const last: Pic["moves"][number] | undefined = pic.moves.at(-1);
      // The same part the same way, one after the other: one movement (the film still plays them in turn).
      if (last && key && last.key === key && last.copies.length + m.copies.length <= 24 && JSON.stringify(last.out) === JSON.stringify(m.out)) last.copies = [...last.copies, ...m.copies];
      else if (pic.moves.length < MOST_MOVES || pics.length >= MAX_SHOTS) pic.moves.push({ ...m, key });
      else pics.push((pic = { dir, moves: [{ ...m, key }], still: [] }));
    }
  }
  return pics.map((p) => {
    const boxes = (copies: readonly string[]) => copies.flatMap((c) => t.boxOf(c) ?? []);
    const points = [...boxes(p.still).flatMap(corners), ...p.moves.flatMap((m) => boxes(m.copies).flatMap((b) => corners(b).flatMap((q) => [q, ...m.out.map((o) => plus(q, [o[0] * 0.8, o[1] * 0.8, o[2] * 0.8]))])))];
    const middle = (b: Box) => [0, 1, 2].map((i) => Math.round((b.min[i] + b.max[i]) * 5) / 10) as V3;
    const moves = p.moves.map((m): ShotMove => ({ items: fold(m.copies, t.all), path: [...m.out].reverse(), start: 0, end: 1, at: boxes(m.copies.slice(0, 3)).map(middle) }));
    return { ...newShot(cameraFor(p.dir, points)), moves: inTurn(moves) };
  });
}

// The list as steps, in the order they are built. `rest`: what never came off a sub-assembly is its first step.
export function turnRound(c: Column, t: Turning): ApartStep[] {
  return inOrder(c).filter((g) => copiesOfGroup(g).length).map((g): ApartStep => {
    const copies = copiesOfGroup(g);
    const shots = shotsFor(g.takes, t);
    const typed = g.title;
    const hebrew = !!typed && /[\u0590-\u05ff]/.test(typed);
    // A title typed in one language shows in both.
    const titleHe = typed ? (hebrew ? typed : "") : titleOf(copies, t.nameOf, "he");
    const title = typed ?? titleOf(copies, t.nameOf);
    const tools = g.sub ? [] : [...new Set(copies.flatMap((x) => toolFor(t.nameOf(x)) ?? []))];
    const own = g.sub && g.sub.column.groups.length ? withRest(g.sub.column, copies, `${g.id}-rest`) : null;
    return {
      kind: g.sub ? "sub" : "step",
      name: g.sub?.name ?? "",
      title: g.sub ? "" : title.slice(0, 200),
      partKeys: fold(copies, t.all),
      camera: shots[0]?.camera ?? null,
      guide: { ...emptyGuide(), titleHe: g.sub ? "" : titleHe.slice(0, 200), shots, tools },
      inner: own ? turnRound(own, t) : [],
    };
  });
}

// What is still on goes in before everything that came off.
export function withRest(c: Column, offered: Iterable<string>, id: string): Column {
  const taken = takenOf(c);
  const left = [...offered].filter((x) => !taken.has(x));
  return left.length ? { groups: [...c.groups, { id, title: null, takes: [{ id, moves: [{ copies: left, out: [] }], by: [], dir: null }], sub: null }], fresh: true } : c;
}

// ---------- Kept on the device ----------

export type Kept = { v: 1; column: Column; alone: boolean; at: number };
export function readKept(text: string | null): Kept | null {
  try {
    const k = JSON.parse(text ?? "null") as Kept | null;
    const good = (c: Column | undefined): boolean => !!c && Array.isArray(c.groups) && c.groups.every((g) => typeof g.id === "string" && Array.isArray(g.takes) && g.takes.every((t) => Array.isArray(t.moves) && t.moves.every((m) => Array.isArray(m.copies) && Array.isArray(m.out))) && (!g.sub || good(g.sub.column)));
    return k?.v === 1 && good(k.column) && k.column.groups.length ? k : null;
  } catch {
    return null;
  }
}
