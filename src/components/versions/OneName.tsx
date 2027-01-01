// The Commit windows' warning about a part used in two sizes under one name (sharedNames in
// lib/model/assembly.ts, Harel 2026-12-29). It never blocks a commit.
// `onShow`: beside Onshape's model, a name shows its parts there.
export function OneName({ names, onShow }: { names?: string[]; onShow?: (name: string) => void }) {
  if (!names?.length) return null;
  return (
    <div className="space-y-1 rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm text-fg">
      <p className="font-semibold text-warn">Two sizes under one name</p>
      {onShow ? (
        <p translate="no" className="flex flex-wrap gap-x-3 font-semibold">
          {names.map((n) => (
            <button key={n} type="button" onClick={() => onShow(n)} className="text-left break-words underline">
              {n}
            </button>
          ))}
        </p>
      ) : (
        <p translate="no" className="font-semibold break-words">{names.join(", ")}</p>
      )}
      <p>The BOM counts them as one part, so the shop would make one size. Put the length in each name in Onshape.</p>
    </div>
  );
}
