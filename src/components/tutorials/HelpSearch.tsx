"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FastLink } from "@/components/ui/FastLink";
import { Icon } from "@/components/ui/Icon";
import { TUTORIALS, categoryById, tutorialHref } from "@/lib/tutorials";
import { inHebrew } from "@/lib/tutorials/hebrew";
import { search, tutorialIndex } from "@/lib/tutorials/search";
import { useHebrewTutorials } from "./useHebrewTutorials";

// The Tutorials page's own search: plain questions ("how do I count parts on the laser") answered
// as you type, each answer opening at the step that matched.
export function HelpSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  // Hebrew mode: the Hebrew copies are searched too, and answers show in Hebrew.
  const he = useHebrewTutorials();
  const index = useMemo(() => tutorialIndex(TUTORIALS, he ?? undefined), [he]);
  const hits = useMemo(() => (q.trim().length >= 2 ? search(index, q, 8) : []), [index, q]);
  const href = (h: (typeof hits)[number]) => tutorialHref(h.item, h.section === null ? undefined : h.section + 1);

  return (
    <div className="relative">
      <Icon name="search" className="pointer-events-none absolute top-3 left-3.5 h-5 w-5 text-subtle" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (!hits.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            router.push(href(hits[Math.min(active, hits.length - 1)]));
          }
        }}
        type="search"
        placeholder="Ask anything: “how do I sync a system from Onshape?”"
        aria-label="Search the tutorials"
        className="input h-12 rounded-xl pl-11 text-base shadow-sm pointer-coarse:min-h-12"
      />
      {q.trim().length >= 2 && (
        <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface shadow-lg">
          {hits.length ? (
            hits.map((h, i) => {
              const t = he?.[h.item.slug] ? inHebrew(h.item, he[h.item.slug]) : null;
              const item = t ?? h.item;
              const step = h.section === null ? null : item.steps[h.section];
              return (
                <FastLink
                  key={h.item.slug}
                  href={href(h)}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0 data-[active=true]:bg-accent/10"
                >
                  <Icon name={categoryById(h.item.category)?.icon ?? "book"} className="mt-0.5 h-5 w-5 shrink-0 text-accent dark:text-[#8aa0ff]" />
                  <span className="min-w-0 flex-1" dir={t ? "rtl" : undefined}>
                    <span translate="no" className="block font-semibold text-fg">{item.title}</span>
                    <span className="block truncate text-sm text-muted">{step ? (
                        t ? (
                          <span translate="no">
                            שלב {h.section! + 1}: {step.title}
                          </span>
                        ) : (
                          <>
                            Step {h.section! + 1}: <span translate="no">{step.title}</span>
                          </>
                        )
                      ) : (
                        <span translate="no">{item.summary}</span>
                      )}</span>
                  </span>
                </FastLink>
              );
            })
          ) : (
            <p className="px-4 py-3 text-sm text-muted">No tutorial matches “{q.trim()}”. Try fewer or other words, or pick a category below.</p>
          )}
        </div>
      )}
    </div>
  );
}
