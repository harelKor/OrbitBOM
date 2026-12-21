import { describe, expect, it } from "vitest";
import { TUTORIALS } from "@/lib/tutorials";
import { searchTutorials } from "@/lib/tutorials/help";
import { inHebrew } from "@/lib/tutorials/hebrew";
import { TUTORIALS_HE } from "./he";

// The tutorials' Hebrew copies (Hebrew mode, Harel 2026-12-20): one per tutorial, the same shape,
// and the same links and keys as the English, so a Hebrew page goes where the English one goes.

const HEBREW = /[א-ת]/;
const links = (s = "") => [...s.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]).sort();
const keys = (s = "") => [...s.matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort();

describe("Hebrew tutorials", () => {
  it("every tutorial has a Hebrew copy, and every copy a tutorial", () => {
    const slugs = TUTORIALS.map((t) => t.slug);
    expect(Object.keys(TUTORIALS_HE).sort()).toEqual([...slugs].sort());
  });

  it("each copy has the English one's shape", () => {
    for (const t of TUTORIALS) {
      const h = TUTORIALS_HE[t.slug];
      if (!h) continue;
      expect(h.steps?.length ?? 0, t.slug).toBe(t.steps.length);
      expect(h.tips?.length ?? 0, t.slug).toBe(t.tips?.length ?? 0);
      expect(h.troubleshoot?.length ?? 0, t.slug).toBe(t.troubleshoot?.length ?? 0);
      expect(!!h.intro, `${t.slug}: intro`).toBe(!!t.intro);
      expect(!!h.open, `${t.slug}: open label`).toBe(!!t.open?.label);
    }
  });

  it("is Hebrew, whole, with the same links and keys", () => {
    for (const t of TUTORIALS) {
      const h = TUTORIALS_HE[t.slug];
      if (!h) continue;
      const he = inHebrew(t, h);
      const pairs: [string, string, string][] = [
        ["title", t.title, he.title],
        ["summary", t.summary, he.summary],
        ["intro", t.intro ?? "", he.intro ?? ""],
        ...t.steps.flatMap((s, i): [string, string, string][] => [
          [`step ${i + 1} title`, s.title, he.steps[i].title],
          [`step ${i + 1}`, s.body, he.steps[i].body],
        ]),
        ...(t.tips ?? []).map((x, i): [string, string, string] => [`tip ${i + 1}`, x, he.tips![i]]),
        ...(t.troubleshoot ?? []).flatMap((x, i): [string, string, string][] => [
          [`problem ${i + 1}`, x.problem, he.troubleshoot![i].problem],
          [`fix ${i + 1}`, x.fix, he.troubleshoot![i].fix],
        ]),
      ];
      for (const [field, en, hb] of pairs) {
        const at = `${t.slug}: ${field}`;
        if (!en) continue;
        // A message quoted from the Onshape panel stays English (the panel isn't translated).
        const quoted = /^“[^”]*”$/.test(hb.trim());
        expect(quoted || (hb !== en && HEBREW.test(hb)), `${at} is not Hebrew`).toBe(true);
        expect(links(hb), `${at} links`).toEqual(links(en));
        expect(keys(hb), `${at} keys`).toEqual(keys(en));
        expect((hb.match(/\*\*/g) ?? []).length % 2, `${at} has an unclosed **`).toBe(0);
      }
      for (const k of h.keywords ?? []) expect(k.trim().length, `${t.slug} keyword`).toBeGreaterThan(1);
    }
  });

  it("Hebrew questions find their tutorial", () => {
    const first = (q: string) => searchTutorials(q, 3, TUTORIALS_HE)[0]?.item.slug;
    expect(first("מה זה מוכן ל-QA")).toBe("statuses-explained");
    expect(first("איך מבטלים טעות")).toBe("undo-and-recent-actions");
    expect(first("להתקין באייפון")).toBe("install-and-offline");
    expect(first("קיצורי מקלדת")).toBe("search-and-shortcuts");
    // English still works in Hebrew mode.
    expect(first("how do i undo a mistake")).toBe("undo-and-recent-actions");
  });
});
