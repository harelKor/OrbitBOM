import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FEATURES } from "@/content/tutorials/features";
import { CATEGORIES, PROMO, TUTORIALS, VIDEOS_BY_ID } from "./index";
import { helpResults, searchTutorials, topics } from "./help";
import { stem, words } from "./search";

const ROOT = process.cwd();
const R = "11111111-2222-3333-4444-555555555555";

// Every page under src/app as a pattern ("/robots/*/fab"), route groups and dev / auth pages left out.
function appPages() {
  const out: string[] = [];
  const walk = (dir: string, parts: string[]) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === "api" || name === "dev" || name.startsWith("_")) continue;
        walk(full, /^\(.*\)$/.test(name) ? parts : [...parts, /^\[.*\]$/.test(name) ? "*" : name]);
      } else if (name === "page.tsx") out.push(`/${parts.join("/")}`);
    }
  };
  walk(path.join(ROOT, "src", "app"), []);
  return out;
}
const PAGES = appPages();
const matchesPage = (href: string) => {
  const segs = href.split("?")[0].split("/").filter(Boolean);
  return PAGES.some((p) => {
    const ps = p.split("/").filter(Boolean);
    return ps.length === segs.length && ps.every((s, i) => s === "*" || s === segs[i] || segs[i] === "{robot}");
  });
};

describe("tutorial content", () => {
  it("has unique kebab-case slugs in known categories", () => {
    const slugs = TUTORIALS.map((t) => t.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const t of TUTORIALS) {
      expect(t.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(CATEGORIES.map((c) => c.id)).toContain(t.category);
    }
  });

  it("every tutorial is complete", () => {
    for (const t of TUTORIALS) {
      expect(t.title.length, t.slug).toBeGreaterThan(5);
      expect(t.summary.length, t.slug).toBeGreaterThan(30);
      expect(t.steps.length, t.slug).toBeGreaterThan(0);
      expect(t.who.length, t.slug).toBeGreaterThan(0);
      expect(t.keywords.length, t.slug).toBeGreaterThan(2);
      for (const s of t.steps) expect(s.body.trim().length, `${t.slug}: ${s.title}`).toBeGreaterThan(20);
    }
  });

  it("links only to tutorials, pages and files that exist", () => {
    const slugs = new Set(TUTORIALS.map((t) => t.slug));
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const t of TUTORIALS) {
      for (const r of t.related ?? []) expect(slugs.has(r), `${t.slug} → related ${r}`).toBe(true);
      if (t.open) expect(matchesPage(t.open.href), `${t.slug} → open ${t.open.href}`).toBe(true);
      const text = [t.intro ?? "", ...t.steps.map((s) => s.body), ...(t.tips ?? []), ...(t.troubleshoot ?? []).map((x) => x.fix)].join("\n");
      for (const [, href] of text.matchAll(/\]\((\/[^)]*)\)/g)) {
        const m = href.match(/^\/tutorials(?:\/([a-z]+))?(?:\/([a-z0-9-]+))?(?:#step-\d+)?$/);
        if (m) {
          if (m[1]) expect(cats.has(m[1] as never), `${t.slug} → ${href}`).toBe(true);
          if (m[2]) expect(slugs.has(m[2]), `${t.slug} → ${href}`).toBe(true);
        } else expect(matchesPage(href), `${t.slug} → ${href}`).toBe(true);
      }
      for (const s of t.steps) {
        if (s.video) expect(s.video, t.slug).toMatch(new RegExp(`^${t.slug}/[a-z0-9-]+$`));
        if (s.still) expect(existsSync(path.join(ROOT, "public", s.still)), `${t.slug} still ${s.still}`).toBe(true);
      }
    }
  });

  it("help patterns name real pages", () => {
    for (const t of TUTORIALS)
      for (const h of t.help ?? []) {
        if (h.startsWith("window:")) expect(h, t.slug).toMatch(/^window:[a-z0-9-]+$/);
        else expect(matchesPage(h.replace(/\/\*\*$/, "")) || h.endsWith("/**"), `${t.slug} help ${h}`).toBe(true);
      }
  });

  it("recorded clips belong to a step", () => {
    const named = new Set(TUTORIALS.flatMap((t) => t.steps.map((s) => s.video).filter(Boolean)));
    for (const id of Object.keys(VIDEOS_BY_ID)) expect(named.has(id) || id === PROMO, `clip ${id} isn't used by any step`).toBe(true);
  });

  it("Pages & features go to real pages", () => {
    for (const f of FEATURES) expect(matchesPage(f.href), f.href).toBe(true);
  });

  // Turned on once every category is written (plan/tutorials.md step 5).
  it.skipIf(TUTORIALS.length < 30)("every page has a tutorial behind its ?", () => {
    const missing = PAGES.filter((p) => !topics.forPage(p.replaceAll("*", R))).filter((p) => !["/login", "/pending"].includes(p));
    expect(missing).toEqual([]);
  });
});

describe("help search", () => {
  it("stems words the same way on both sides", () => {
    expect(stem("syncing")).toBe(stem("sync"));
    expect(stem("cutting")).toBe(stem("cut"));
    expect(stem("statuses")).toBe(stem("status"));
    expect(stem("batches")).toBe(stem("batch"));
    expect(stem("ordered")).toBe(stem("order"));
    expect(words("How do I sync a system?")).toEqual(["sync", "system"]);
  });

  const first = (q: string) => searchTutorials(q)[0]?.item.slug;
  it("answers plain questions", () => {
    expect(first("syncing system in onshape")).toBe("sync-system");
    expect(first("how do I pull changes from onshape")).toBe("sync-system");
    expect(first("update bom")).toBe("sync-system");
    expect(first("onshpae")).toBe("sync-system");
    expect(first("onsh")).toBe("sync-system");
    expect(first("how do i make a batch for the laser")).toBe("shop-fab-batches");
    expect(first("cutting parts on the cnc")).toBe("shop-fab-batches");
    expect(first("where do I download the dxf")).toBe("shop-fab-batches");
  });

  it("opens at the step that matched", () => {
    const hit = searchTutorials("commit changes")[0];
    expect(hit.item.slug).toBe("sync-system");
    expect(hit.item.steps[hit.section!].title).toMatch(/commit/i);
  });

  it("opens at the top when the title answers the question", () => {
    expect(searchTutorials("syncing system in onshape")[0].section).toBeNull();
  });

  it("stays quiet when nothing fits", () => {
    expect(searchTutorials("banana smoothie recipe")).toEqual([]);
  });

  it("offers pages the member can use, for their robot", () => {
    const build = helpResults("order list", "build", R);
    expect(build.pages[0]?.title).toBe("Orders: Order list");
    expect(helpResults("laser", "build", R).pages[0]?.href).toBe(`/robots/${R}/fab`);
    expect(helpResults("settings", "build", R).pages.map((p) => p.title)).not.toContain("Settings");
    expect(helpResults("settings", "edit", R).pages[0]?.title).toBe("Settings");
    expect(helpResults("shop fab", "build", null).pages.map((p) => p.title)).not.toContain("Shop Fab");
  });

  it("finds pages by Hebrew words too", () => {
    const page = (q: string) => helpResults(q, "build", R).pages[0]?.title;
    expect(page("ייצור")).toBe("Shop Fab");
    expect(page("לייזר")).toBe("Shop Fab");
    expect(page("מלאי")).toBe("Inventory");
    expect(page("הרכבה")).toBe("Assembly guide");
    expect(page("הדפסות")).toBe("3D Printing");
  });

  it("has the pit, lent items and post processing, and a playing robot's issues", () => {
    expect(helpResults("pit", "build", R).pages[0]?.title).toBe("Pit");
    expect(helpResults("lend", "build", R).pages[0]?.href).toBe("/inventory/lending");
    expect(helpResults("post processing", "build", R).pages[0]?.href).toBe(`/robots/${R}/fab?show=post`);
    expect(helpResults("notifications", "build", R).pages[0]?.title).toBe("Profile");
    expect(helpResults("broken", "build", R).pages.map((p) => p.title)).not.toContain("Robot issues");
    expect(helpResults("broken", "build", R, undefined, true).pages[0]?.title).toBe("Robot issues");
  });
});

describe("? topics", () => {
  it("picks the page's tutorial, the most specific first", () => {
    expect(topics.forPage("/onshape/panel", "?documentId=x")?.slug).toBe("sync-system");
    expect(topics.forPage(`/robots/${R}/fab`)?.slug).toBe("shop-fab-batches");
    expect(topics.forPage(`/robots/${R}/fab`, "?machine=laser")?.slug).toBe("shop-fab-batches");
  });
  it("lets an open window win", () => {
    expect(topics.topic(`/robots/${R}/fab`, "", "commit")?.slug).toBe("sync-system");
    expect(topics.topic(`/robots/${R}/fab`, "", "no-such-window")?.slug).toBe("shop-fab-batches");
  });
});
