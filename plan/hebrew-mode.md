# Hebrew mode (planned and built 2026-12-20)

Harel asked for a "Hebrew mode": first for buttons and important things, then, after he saw the
size, "switch everything to hebrew in that mode not just important stuff" (Harel, 2026-12-20).
This note is the agreed design and the brief for the session that builds it. Once it's built,
update the Progress section at the bottom and the "Hebrew mode" bullet in `CLAUDE.md`.

## What the member sees

- A switch in the left menu's Appearance section (`src/components/shell/Appearance.tsx`):
  English / עברית. It's kept per browser like card size and colour: stored in the
  `orbit-appearance` localStorage object (`APPEARANCE_KEY` in `src/components/shell/boot-scripts.ts`),
  so it's ready before the first paint. Not stored per member in the database.
- With Hebrew on, every piece of the app's own text is Hebrew:
  - the menus and the top bar;
  - page titles and headings;
  - buttons, tabs, filters and dropdown items;
  - statuses, machines and other fixed lists from `src/config/`;
  - windows, confirms and toasts;
  - empty states, tooltips (`title`), placeholders and `aria-label`s;
  - the help tutorials, if they're reachable.
- **Stays exactly as typed** (team data and CAD): part names and codes, Onshape names, system and
  robot names, inventory items, categories and locations (edited on /settings), people's names,
  comments, notes, steps, chat/AI answers, numbers and units, file names.
- **Stays English on purpose:**
  - drawings (engineering sheets that leave the app);
  - the Onshape panel (`/onshape/panel`, it lives inside Onshape);
  - MCP tool text (`src/lib/mcp/`), since members' own Claude reads it;
  - server logs and the database.
- Direction: the page stays left-to-right and only the words change. Recommended in chat and not
  objected to (2026-12-20). Flipping the layout to RTL would move every panel and the 3D tools and
  make English part codes awkward. Hebrew runs read right-to-left inside their own element
  (`dir="auto"` where a label is a whole Hebrew sentence, if needed). Ask Harel before doing RTL.
- `<html lang>` becomes "he" in Hebrew mode (screen readers, fonts); the app's font must have Hebrew
  glyphs. Check, and fall back to a system Hebrew font if not.

## How: one word list, translated in the page

Don't wrap 800+ buttons in `t()` calls across hundreds of files. Instead:

1. **Word list:** `src/config/hebrew.ts`.
   - `exact`: English phrase → Hebrew, matched on the whole trimmed text of a text node or attribute.
   - `patterns`: sentences built around numbers or names, e.g. `"{n} parts"` → `"{n} חלקים"`,
     `"Rename {n} parts in OrbitParts"`. `{n}` is a number and `{x}` is any text, which is kept
     untranslated. Plurals: separate entries for 1 and many where the English differs
     ("1 part" / "{n} parts").
   - The session writes the Hebrew itself: short, the words a high-school FRC shop uses. Keep
     English for terms the team says in English: CAD, BOM, Onshape, COTS, CNC, QA, Fab when it's
     a name. Add a short glossary at the top of the file so the same word is always translated
     the same way.
2. **Translator:** `src/components/shell/Hebrew.tsx`, a client component mounted once in the root
   layout, next to `GridGlide`.
   - When Hebrew is on, it walks `document.body` and translates every text node and the
     `title` / `placeholder` / `aria-label` / `alt` attributes (and `value` on button inputs).
   - Then it watches with a MutationObserver (childList, characterData, subtree, those attributes)
     and translates what React adds or changes. Each frame it batches the work and translates only
     what changed.
   - **Change `node.nodeValue` in place.** Never replace, wrap or move nodes: that is what breaks
     React under Google Translate. React later sets `nodeValue` back to English on a re-render; the
     observer sees it and translates again. Remember the English per node (a WeakMap), so turning
     Hebrew off restores it without a reload.
   - Skip anything inside `[translate="no"]`, `input`, `textarea`, `[contenteditable]`, `code`,
     `pre`, `svg text` and `canvas`.
   - Skip anything that matches no entry. That's what keeps team data safe in most cases.
3. **Team data is marked `translate="no"`** (the standard HTML attribute). Even with exact matching,
   a part named "Spacer" or an item named "Bearings" could match a UI word. Put it on the shared
   places that render team text: part name / code cells and cards, item names, system / robot
   names, category names, comments, notes, step text, people's names. Find them through the
   shared components (`src/components/bom/`, `inventory/`, `assembly/`, `shell/`), not page by page.
4. **No hydration trouble:** translate only after React has hydrated (the component's effect
   runs after), never from a boot script before. React 19 throws away server HTML on a text
   mismatch.
   - To avoid a flash of English on load, the boot script may add `data-he` to `<html>` and
     globals.css hides `main` and the nav (`visibility: hidden`) until the translator's first
     pass removes it.
   - Keep a 1 s safety timeout that shows the page anyway.
5. **Dates:** `LocalTime` (`src/components/ui/LocalTime.tsx`) can format with `he-IL` in Hebrew
   mode (day / month names). Numbers stay as they are.
6. **Missing words:** a script `npm run hebrew:missing`, in `scripts/`, lists English text the list
   doesn't cover. It pulls JSX text, string attributes, `toast.*("…")` and template literals from
   `src/` with a simple parser or regex, as in the rough count below.
   - A unit test checks the list: no empty values, no duplicate keys, every `{n}` / `{x}` kept in
     the Hebrew.
   - Missing words are not a failing check: new features may ship in English and be added later.
   - Add a CLAUDE.md rule: "a new UI string → add its Hebrew to `src/config/hebrew.ts`".

Rough size (2026-12-20 count):
- about 800 distinct fixed labels and attributes in `.tsx` files;
- about 630 toasts and template strings with variables;
- messages from server actions (`src/app/**/actions.ts`, `src/lib/**`) that reach the screen.

That's about 2,000–3,000 entries in all. Do it in passes: shell and nav, then statuses and
config lists, then BOM / system pages, To Fab, Inventory, COTS and orders, Assembly, CAD,
Settings, then windows and toasts. Commit after each pass.

## Checks

- Typecheck, lint, the word-list test and touched tests. No database changes are expected.
- On the local site (README "Local development", Dev sign-in), with Hebrew on, walk every page in
  the left menu at desktop and phone width (375 px).
- Look for: English left over, team data wrongly translated, overflow from longer Hebrew labels
  (buttons must not wrap badly; touch targets stay ≥ 36 px), console errors (hydration, React
  "removeChild" errors), and typing in fields still working.
- Check performance on a long BOM or inventory page: the observer must not make scrolling or
  filtering slow. Measure a filter change with Hebrew on and off.
- Turn Hebrew off without a reload: everything is English again.

## Progress

- 2026-12-20: planned (this note).
- 2026-12-20: built, in passes (shell and config lists; BOM, system pages and To Fab; Inventory,
  lending, shop map, COTS and orders; Assembly and CAD; Settings, members and profile; windows,
  toasts and server messages). Committed locally, not deployed yet.
  - Switch: Appearance → Language (English / עברית), `lang` in the `orbit-appearance` object; the
    boot script sets `lang="he"`, `data-lang="he"` and `data-he-wait` (body hidden up to 1 s).
  - Word list `src/config/hebrew.ts`: about 2,400 phrases and 580 patterns, glossary at the top.
    Matcher `src/lib/hebrew/translate.ts` (tests next to it; `src/config/hebrew.test.ts` checks the
    list). `npm run hebrew:missing [-- --area <name>]` lists what's left; it also reports a plain
    phrase that only a loose pattern catches ("Already on the shelf" by "{x} on the shelf").
  - Translator `src/components/shell/Hebrew.tsx` (`HebrewMode` in the root layout; `useLang()`,
    `he()` for text that never reaches the DOM, such as `prompt()`).
- How it differs from the design above, and why:
  - Work happens in the MutationObserver callback, not batched per frame: the callback runs before
    paint, so nothing flashes English, and our own writes are dropped with `takeRecords()`.
  - Runs of adjacent text nodes (React writes "Delete ", "3", " parts" as three) are matched as one
    phrase; the Hebrew goes in the first node and the others are emptied. Text joined with " · " is
    translated piece by piece, names kept.
  - Hydration: an element is changed only once React has claimed it (its `__reactFiber$` key);
    others wait and are retried every 120 ms for up to 3 s.
  - Patterns: `{n}` / `{m}` are numbers; `{t}` is text that must itself be in the list (a status
    inside a sentence), or the pattern doesn't apply; any other name is kept as it is. Kept text
    never crosses `, · : ;` (except a list that ends the pattern) and never starts with a small
    English word ("the", "it", "from"…), so a loose pattern can't swallow a sentence. The most
    specific pattern is tried first.
  - Hebrew is wrapped in bidi isolates (U+2067 … U+2069) so it reads right to left inside the
    left-to-right layout; aria-label and alt aren't wrapped. A field's placeholder and title are
    translated (its value never is); `:placeholder-shown` is `direction: rtl` so a long Hebrew
    placeholder shows its start on phones.
  - Font: Rubik (Hebrew subset only) before Jost; English keeps Jost.
  - `/onshape` (the panel) is left alone, as planned.
  - Tutorials: the help pages around them and the categories are Hebrew, but each tutorial's
    title, summary, steps and tips are `translate="no"`. Their Markdown splits sentences around
    bold words, which a word list can't follow, so they stay whole in English rather than
    half-translated. A Hebrew copy of the 92 tutorials (~435 KB) would be its own job.
  - Tutorials in Hebrew (2026-12-21, Harel approved the design): each of the 71 tutorials has a
    `<slug>.he.ts` beside it (`hebrew({...})`, type `TutorialHe` in `src/lib/tutorials/types.ts`),
    listed per category in `<category>/he.ts` and all in `src/content/tutorials/he.ts`. A missing
    field falls back to the English. Tutorial pages are server-rendered and don't know the
    language, so they render both copies (`components/tutorials/Dual.tsx`, `Prose only=…`) and
    CSS on `html[data-lang]` shows one; the article and rows read RTL in Hebrew (`.he-rtl`). The
    help window, the top-bar search and the help search load the Hebrew as its own chunk, only in
    Hebrew mode (`loadHebrewTutorials`, `useHebrewTutorials`). Search indexes both languages
    (`search.ts`: Hebrew prefixes and plurals matched loosely). The Onshape panel stays English,
    so panel buttons and messages stay English in those copies. `he.test.ts` checks every
    tutorial has a copy with the same steps, tips, links and keys.
- Checked on the local site at desktop and 375 px: every page in the left menu, Settings tabs,
  members, profile, tutorials, a confirm window; typing in fields; turning Hebrew off without a
  reload; no hydration or React errors. 5,000 rows translate in about 0.1 s and 5,000 changed
  cells in about 20 ms. The local database has few parts, so BOM, CAD and assembly views were seen
  with little data: look over those with real data after the deploy.
