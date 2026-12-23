// A deep copy of what the server's cache keeps (cache.ts): database rows and the lists, Maps and
// Sets made of them. The same result as structuredClone, which was the most expensive step of
// every big page (measured 2026-12-23: 60-200 ms of the server's one core per view), in about
// half the time because it only knows plain data. Anything else (a typed array, a class of its
// own, an object that points back at itself) goes to structuredClone.
export function clone<T>(value: T): T {
  try {
    return copy(value, 0) as T;
  } catch (err) {
    if (err === NOT_PLAIN) return structuredClone(value);
    throw err;
  }
}

const NOT_PLAIN = Symbol("not plain data");
// Deeper than any row; a cycle ends here instead of never.
const MAX_DEPTH = 60;

function copy(v: unknown, depth: number): unknown {
  if (typeof v !== "object" || v === null) {
    if (typeof v === "function" || typeof v === "symbol") throw NOT_PLAIN;
    return v;
  }
  if (depth > MAX_DEPTH) throw NOT_PLAIN;
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = copy(v[i], depth + 1);
    return out;
  }
  const proto = Object.getPrototypeOf(v);
  if (proto === Object.prototype || proto === null) {
    const out: Record<string, unknown> = {};
    const from = v as Record<string, unknown>;
    for (const k of Object.keys(from)) {
      const x = from[k];
      // The usual case first: most of a row's columns are text, numbers and nulls.
      out[k] = typeof x === "string" || typeof x === "number" || x === null ? x : copy(x, depth + 1);
    }
    return out;
  }
  if (proto === Date.prototype) return new Date((v as Date).getTime());
  if (proto === Map.prototype) {
    const out = new Map();
    for (const [k, x] of v as Map<unknown, unknown>) out.set(copy(k, depth + 1), copy(x, depth + 1));
    return out;
  }
  if (proto === Set.prototype) {
    const out = new Set();
    for (const x of v as Set<unknown>) out.add(copy(x, depth + 1));
    return out;
  }
  throw NOT_PLAIN;
}
