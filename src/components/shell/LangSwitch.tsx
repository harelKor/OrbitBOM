"use client";

import { Segmented } from "@/components/ui/Segmented";
import { APPEARANCE_KEY } from "./boot-scripts";
import { setLang, useLang, type Lang } from "./Hebrew";

// English / עברית on the pages before the app, where there's no Appearance yet. Kept in the same place.
export function LangSwitch({ className = "" }: { className?: string }) {
  const lang = useLang();
  const pick = (next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ ...JSON.parse(localStorage.getItem(APPEARANCE_KEY) ?? "null"), lang: next }));
    } catch {}
  };
  return (
    <div className={className}>
      <Segmented
        label="Language"
        value={lang}
        onChange={pick}
        options={[
          { value: "en", label: "English" },
          { value: "he", label: "עברית" },
        ]}
      />
    </div>
  );
}
