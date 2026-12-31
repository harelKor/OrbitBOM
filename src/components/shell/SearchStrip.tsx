"use client";

import { useFilters } from "./FilterContext";
import { nothingText } from "./nothingText";

// The top bar's search is far from the parts it narrows, so the page says so above them, with one
// press to see everything.
export function SearchStrip() {
  const { filters, setFilters } = useFilters();
  const q = filters.q.trim();
  if (!q) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-sm">
      <span>Showing only</span>
      <b translate="no" dir="auto" className="min-w-0 max-w-full truncate">“{q}”</b>
      <button type="button" onClick={() => setFilters({ q: "" })} className="btn ml-auto min-h-8 py-1 active:scale-[0.98] pointer-coarse:min-h-9">
        Show all
      </button>
    </div>
  );
}

// The text an empty section shows: its own, or that the search left nothing.
export function useNothingText() {
  const { filters } = useFilters();
  return (text: string) => nothingText(filters.q, text);
}
