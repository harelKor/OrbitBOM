"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createTranslator, isolate, stripIsolates, type WordList } from "@/lib/hebrew/translate";

// Hebrew mode (plan/hebrew-mode.md, Harel 2026-12-20): with עברית picked in Appearance, every piece
// of the app's own text shows in Hebrew; team data stays as typed. Instead of t() calls in every
// file, this walks the page after React has drawn it and changes the text of each text node in
// place (nodeValue), from the word list in src/config/hebrew.ts. Nodes are never replaced, wrapped
// or moved: that is what breaks React under Google Translate. When React writes English back on a
// re-render, the observer sees it and translates again. Skipped: [translate="no"] (team data),
// fields, code, svg, canvas, and anything the list doesn't name.

export const LANG_EVENT = "orbit:lang";
export type Lang = "en" | "he";

export function currentLang(): Lang {
  return typeof document !== "undefined" && document.documentElement.dataset.lang === "he" ? "he" : "en";
}

// Hebrew on or off, for code that formats text itself (dates, prompts). English on the server and
// until the page is live, so hydration matches.
export function useLang(): Lang {
  return useSyncExternalStore(
    (fire) => {
      window.addEventListener(LANG_EVENT, fire);
      return () => window.removeEventListener(LANG_EVENT, fire);
    },
    currentLang,
    () => "en",
  );
}

// The page's language, set from Appearance (kept in its localStorage object).
export function setLang(lang: Lang) {
  const root = document.documentElement;
  root.lang = lang;
  if (lang === "he") root.dataset.lang = "he";
  else delete root.dataset.lang;
  window.dispatchEvent(new Event(LANG_EVENT));
}

let translator: ((s: string) => string | null) | null = null;
let loading: Promise<(s: string) => string | null> | null = null;
// The word list is its own chunk, fetched only by browsers in Hebrew mode.
function loadTranslator() {
  loading ??= import("@/config/hebrew").then((m: { HEBREW: WordList }) => (translator = createTranslator(m.HEBREW)));
  return loading;
}

// For text the page shows outside the DOM (a browser prompt, the tab title): the Hebrew when
// Hebrew mode is on and the list knows it, else the English.
export function he(text: string): string {
  if (currentLang() !== "he" || !translator) return text;
  return stripIsolates(translator(text) ?? text);
}

const ATTRS = ["title", "placeholder", "aria-label", "alt"] as const;
const SKIP = '[translate="no"], input, textarea, select[data-no-he], [contenteditable=""], [contenteditable="true"], code, pre, svg, canvas, script, style, noscript';
// Team data and the Onshape panel: neither their text nor their attributes change.
const TEAM_DATA = '[translate="no"], [data-onshape-panel]';
const BUTTON_INPUTS = 'input[type="button"], input[type="submit"], input[type="reset"]';

// What React (or the server) last wrote, and what we wrote over it.
type Seen = { en: string; out: string };

export function HebrewMode() {
  useEffect(() => {
    const root = document.documentElement;
    const texts = new WeakMap<Text, Seen>();
    const attrs = new WeakMap<Element, Map<string, Seen>>();
    let observer: MutationObserver | null = null;
    let retry = 0;
    let titleEn = "";
    // Elements in a Suspense boundary React hasn't hydrated yet: changing their text would make
    // hydration fail, so they wait until React has claimed them (3 s at most: an element React
    // never claims isn't React's, and is safe to change).
    const pending = new Map<Element, number>();
    const fiberKey = () => Object.keys(document.body).find((k) => k.startsWith("__reactFiber$"));
    let key = fiberKey();
    const claimed = (el: Element) => {
      key ??= fiberKey();
      return !key || key in el;
    };
    const skipped = (el: Element) => !!el.closest(SKIP);

    const englishOf = (node: Text) => {
      const s = texts.get(node);
      return s && node.nodeValue === s.out ? s.en : (node.nodeValue ?? "");
    };
    const write = (node: Text, en: string, out: string) => {
      texts.set(node, { en, out });
      if (node.nodeValue !== out) node.nodeValue = out;
    };

    // One element's own text: each run of text nodes side by side (React writes "Delete ", "3",
    // " parts" as three) is matched as one phrase first, its Hebrew put in the run's first node and
    // the others emptied; a run the list doesn't know as a whole goes node by node.
    const doText = (el: Element, t: (s: string) => string | null) => {
      let group: Text[] = [];
      const flush = () => {
        if (!group.length) return;
        const en = group.map(englishOf);
        const whole = group.length > 1 ? t(en.join("")) : null;
        if (whole != null) {
          const i = en.findIndex((s) => s.trim());
          group.forEach((n, j) => write(n, en[j], j === i ? spaced(whole, isolate(whole.trim())) : ""));
        } else
          group.forEach((n, j) => {
            const he = t(en[j]);
            write(n, en[j], he == null ? en[j] : spaced(en[j], isolate(he.trim())));
          });
        group = [];
      };
      for (let c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === Node.TEXT_NODE) group.push(c as Text);
        else if (c.nodeType !== Node.COMMENT_NODE) flush();
      }
      flush();
    };

    const doAttrs = (el: Element, t: (s: string) => string | null) => {
      const names: string[] = [...ATTRS];
      if (el.matches(BUTTON_INPUTS)) names.push("value");
      let seen = attrs.get(el);
      for (const name of names) {
        const now = el.getAttribute(name);
        if (now == null) continue;
        const s = seen?.get(name);
        const en = s && now === s.out ? s.en : now;
        const he = t(en);
        const out = he == null ? en : name === "aria-label" || name === "alt" ? he : isolate(he);
        if (!seen) attrs.set(el, (seen = new Map()));
        seen.set(name, { en, out });
        if (now !== out) el.setAttribute(name, out);
      }
    };

    const doElement = (el: Element, t: (s: string) => string | null) => {
      if (!el.isConnected || el.closest(TEAM_DATA)) return;
      if (!claimed(el)) {
        const since = pending.get(el) ?? performance.now();
        if (performance.now() - since < 3000) {
          pending.set(el, since);
          return;
        }
      }
      pending.delete(el);
      // A field's own text is what the member typed; its placeholder and tooltip are ours.
      if (!skipped(el)) doText(el, t);
      doAttrs(el, t);
    };

    const doTitle = (t: (s: string) => string | null) => {
      if (document.title === titleEn || !document.title) return;
      const en = document.title;
      const he = t(en);
      const out = he == null ? null : stripIsolates(he);
      titleEn = out ?? en;
      if (out) document.title = titleEn = out;
    };

    // Every element under `top` that holds text or one of the attributes.
    const gather = (top: Node, into: Set<Element>) => {
      if (top.nodeType === Node.TEXT_NODE) {
        if (top.parentElement) into.add(top.parentElement);
        return;
      }
      if (!(top instanceof Element)) return;
      into.add(top);
      const walker = document.createTreeWalker(top, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.parentElement) into.add(n.parentElement);
      for (const e of top.querySelectorAll("[title], [placeholder], [aria-label], [alt], " + BUTTON_INPUTS)) into.add(e);
    };

    const run = (els: Iterable<Element>, t: (s: string) => string | null) => {
      for (const el of els) doElement(el, t);
      doTitle(t);
      // Our own writes come back as mutations: drop them.
      observer?.takeRecords();
      if (pending.size && !retry) retry = window.setTimeout(retryPending, 120);
    };
    const retryPending = () => {
      retry = 0;
      if (!translator || currentLang() !== "he") return pending.clear();
      run([...pending.keys()], translator);
    };

    const start = (t: (s: string) => string | null) => {
      const all = new Set<Element>();
      gather(document.body, all);
      observer = new MutationObserver((records) => {
        const els = new Set<Element>();
        for (const r of records) {
          if (r.type === "characterData") {
            if (r.target.parentElement) els.add(r.target.parentElement);
          } else if (r.type === "attributes") els.add(r.target as Element);
          else {
            if (r.target instanceof Element) els.add(r.target);
            r.addedNodes.forEach((n) => gather(n, els));
          }
        }
        run(els, t);
      });
      // Watched before the first pass so nothing React draws meanwhile is missed.
      observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: [...ATTRS, "value"] });
      const head = document.querySelector("title");
      if (head) observer.observe(head, { childList: true, characterData: true, subtree: true });
      run(all, t);
      delete root.dataset.heWait;
    };

    const stop = () => {
      observer?.disconnect();
      observer = null;
      pending.clear();
      // English back without a reload: every node and attribute we changed gets its English.
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        const s = texts.get(n);
        if (s && n.nodeValue === s.out) n.nodeValue = s.en;
        texts.delete(n);
      }
      for (const el of document.body.querySelectorAll("[title], [placeholder], [aria-label], [alt], " + BUTTON_INPUTS)) {
        const seen = attrs.get(el);
        if (!seen) continue;
        for (const [name, s] of seen) if (el.getAttribute(name) === s.out) el.setAttribute(name, s.en);
        attrs.delete(el);
      }
      if (titleEn && document.title === titleEn) titleEn = "";
    };

    let on = false;
    const sync = () => {
      const want = currentLang() === "he" && !location.pathname.startsWith("/onshape");
      if (want === on) return;
      on = want;
      if (!want) {
        stop();
        delete root.dataset.heWait;
        return;
      }
      loadTranslator().then(
        (t) => on && !observer && start(t),
        () => delete root.dataset.heWait,
      );
    };
    sync();
    window.addEventListener(LANG_EVENT, sync);
    return () => {
      window.removeEventListener(LANG_EVENT, sync);
      clearTimeout(retry);
      // A word list still loading must not start a second translator after an unmount (React
      // runs effects twice in development).
      on = false;
      observer?.disconnect();
    };
  }, []);
  return null;
}

// The Hebrew with the English node's own spaces around it ("Delete " → "מחק ").
function spaced(en: string, he: string) {
  const m = /^(\s*)[\s\S]*?(\s*)$/.exec(en)!;
  return m[1] + he + m[2];
}
