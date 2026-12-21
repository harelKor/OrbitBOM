import type { ElementType, ReactNode } from "react";

// Tutorial text in both languages, for server-drawn pages. The server can't know the member's
// language (it's kept in the browser), so a tutorial page carries its English and its Hebrew copy
// and globals.css shows the one that matches `html[data-lang]`: no flash, nothing for hydration to
// trip on (Hebrew mode, Harel 2026-12-20). Both are team-style text the word list leaves alone.
export const onlyEn = { "data-only-en": "" } as const;
export const onlyHe = { "data-only-he": "", dir: "rtl", lang: "he" } as const;

export function Dual({ as: Tag = "span", en, he, ...rest }: { as?: ElementType; en: ReactNode; he?: ReactNode; className?: string; id?: string }) {
  if (he === undefined || he === null || he === "") return <Tag translate="no" {...rest}>{en}</Tag>;
  return (
    <>
      <Tag translate="no" {...onlyEn} {...rest}>
        {en}
      </Tag>
      <Tag translate="no" {...onlyHe} {...rest}>
        {he}
      </Tag>
    </>
  );
}
