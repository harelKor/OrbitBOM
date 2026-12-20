// A name with a suggested new one waiting (Robot A's letter bump, plan/part-naming.md): the part of
// the old name that changes is crossed out, the new name follows in a highlighted box (Harel,
// 2026-12-19). ✓ / ✕ on the card decide it. Only the shared start of the name shrinks, so the
// crossed-out letter and the box always show; on a card (`full` off) the box holds just the new
// ending, which is all a phone-width card has room for.
// A part's name is team data: Hebrew mode leaves it as typed (translate="no").
export function BumpedName({ name, to, full = false }: { name: string; to?: string | null; full?: boolean }) {
  if (!to || to === name) return <span translate="no">{name}</span>;
  let same = 0;
  while (same < name.length && same < to.length && name[same] === to[same]) same++;
  return (
    <span translate="no" className="inline-flex max-w-full min-w-0 items-center align-middle" title={`${name} → ${to}`}>
      <span className="min-w-0 truncate">{name.slice(0, same)}</span>
      {same < name.length && <s className="shrink-0 text-rose-500 decoration-2">{name.slice(same)}</s>}
      <span className="ml-1 shrink-0 rounded bg-amber-300/40 px-1 font-mono text-amber-900 ring-1 ring-amber-500/70 dark:text-amber-200">{full ? to : to.slice(same)}</span>
    </span>
  );
}
