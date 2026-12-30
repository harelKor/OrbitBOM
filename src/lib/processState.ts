// One value for the whole server process, whichever bundle asks for it.
//
// The production build puts a server file into more than one bundle: the pages and server actions
// get one copy, the API routes another, instrumentation and the proxy their own (checked in
// .next/server on 2026-12-30: src/lib/model/build.ts and src/lib/onshape/client.ts each run as two
// modules). Each copy has its own module-level variables, so a queue, a lock or a pause kept in the
// module only holds within its own bundle: a model build from the viewer's API route didn't wait for
// Update CAD's commit from a server action, and two copies could refresh the same Onshape token at once.
// Kept on globalThis instead, as data/cache.ts and data/meter.ts already did (2026-12-23).
//
// `key` names the value for the whole process, so it must be unique across the app. `init` runs once,
// by whichever copy asks first; every copy then gets that same value.

type Holder = { orbitState?: Map<string, unknown> };

export function processState<T>(key: string, init: () => T): T {
  const holder = globalThis as unknown as Holder;
  const all = (holder.orbitState ??= new Map());
  if (!all.has(key)) all.set(key, init());
  return all.get(key) as T;
}
