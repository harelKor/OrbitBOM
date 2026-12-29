// Back closes the newest open window instead of leaving the page (a part's window, a phone's side
// drawer), as an item's window already does with its ?item= address.
//
// Opening adds a browser history entry with the same address and a mark in its state. Back lands on
// the entry before it, and whatever opened after that entry closes. Closing with × leaves the entry
// where it is: going back from code would cancel a page the same press is moving to (a link inside
// the window). The next window reuses such a spent entry, and Back passes over it.

const MARK = "orbitWindow";
type Mark = { id: string; depth: number };
type Entry = { id: string; close: () => void; own?: () => Element | null };

type Browser = {
  history: Pick<History, "state" | "pushState" | "replaceState" | "back">;
  href: () => string;
  // The newest open modal window, and a way to ask it to close as Esc does.
  topModal: () => Element | null;
  askToClose: (modal: Element) => void;
};

export function makeBackStack(b: Browser) {
  let open: Entry[] = [];
  // The marked entry the browser is on, as far as we know: leaving a spent one is what to pass over.
  let here: (Mark & { href: string }) | null = null;
  let made = 0;
  const markOf = (state: unknown): Mark | null => (state as Record<string, Mark> | null)?.[MARK] ?? null;
  const isOpen = (id: string) => open.some((e) => e.id === id);

  const mark = (id: string) => {
    const now = markOf(b.history.state);
    const spent = !!now && !isOpen(now.id);
    const m: Mark = { id, depth: spent ? now.depth : (now?.depth ?? 0) + 1 };
    // The state holds the router's own data too: kept, or it would load the page again on Back.
    const state = { ...(b.history.state as object | null), [MARK]: m };
    if (spent) b.history.replaceState(state, "");
    else b.history.pushState(state, "");
    here = { ...m, href: b.href() };
  };

  return {
    opened(entry: Omit<Entry, "id">): string {
      // Different after a reload, when an old entry's mark is still in the history.
      const id = `${Date.now().toString(36)}.${++made}`;
      mark(id);
      open = [...open, { ...entry, id }];
      return id;
    },
    closed(id: string) {
      open = open.filter((e) => e.id !== id);
    },
    // The page changed: the entry shown now is what counts.
    moved() {
      const m = markOf(b.history.state);
      here = m && { ...m, href: b.href() };
    },
    popped(state: unknown) {
      const to = markOf(state);
      const from = here;
      here = to && { ...to, href: b.href() };
      const above = open.slice(open.findIndex((e) => e.id === to?.id) + 1);
      const top = above.at(-1);
      if (top) {
        // Another window over ours (a question, the drawing editor with unsaved edits): Back is for
        // that one, closed as Esc closes it, and ours keeps an entry for the next Back.
        const modal = b.topModal();
        if (modal && modal !== (top.own?.() ?? null)) {
          mark(top.id);
          b.askToClose(modal);
          return;
        }
        open = open.filter((e) => !above.includes(e));
        for (const e of above.reverse()) e.close();
        return;
      }
      // From a window's spent entry back to the same page: nothing would have changed on screen.
      if (from && !isOpen(from.id) && from.id !== to?.id && (to?.depth ?? 0) < from.depth && from.href === b.href()) b.history.back();
    },
  };
}
