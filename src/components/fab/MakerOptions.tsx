// The people a batch can be for, in a <select>: the Build team first, in yellow (Harel, 2026-12-17).
// `current` keeps a maker who isn't a member any more.
export function MakerOptions({ buildNames, memberNames, current }: { buildNames: string[]; memberNames: string[]; current?: string | null }) {
  return (
    <>
      {buildNames.length > 0 && (
        <optgroup label="Build team">
          {buildNames.map((n) => (
            <option key={n} value={n} translate="no" className="bg-amber-100 font-bold text-amber-900">
              {n}
            </option>
          ))}
        </optgroup>
      )}
      <optgroup label={buildNames.length ? "Everyone else" : "Members"}>
        {[...new Set([...(current ? [current] : []), ...memberNames])]
          .filter((n) => !buildNames.includes(n))
          .map((n) => (
            <option key={n} value={n} translate="no" className="bg-surface font-normal text-fg">
              {n}
            </option>
          ))}
      </optgroup>
    </>
  );
}
