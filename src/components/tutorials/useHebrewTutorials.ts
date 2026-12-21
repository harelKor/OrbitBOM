"use client";

import { useEffect, useState } from "react";
import { useLang } from "@/components/shell/Hebrew";
import { type HebrewTutorials, hebrewTutorialsNow, loadHebrewTutorials } from "@/lib/tutorials/hebrew";

// The tutorials' Hebrew copies in Hebrew mode (fetched the first time they're wanted), else null.
export function useHebrewTutorials(): HebrewTutorials | null {
  const lang = useLang();
  const [he, setHe] = useState<HebrewTutorials | null>(hebrewTutorialsNow);
  useEffect(() => {
    if (lang !== "he" || he) return;
    let live = true;
    void loadHebrewTutorials().then((m) => live && setHe(m));
    return () => {
      live = false;
    };
  }, [lang, he]);
  return lang === "he" ? he : null;
}
