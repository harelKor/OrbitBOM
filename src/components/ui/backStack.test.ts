import { describe, expect, it } from "vitest";
import { makeBackStack } from "./backStack";

// A browser's history with one tab: entries hold an address and a state, and going back tells the page.
function browser() {
  let entries: { href: string; state: unknown }[] = [{ href: "/before", state: { page: 0 } }, { href: "/system", state: { page: 1 } }];
  let at = 1;
  let modal: object | null = null;
  const asked: object[] = [];
  const history = {
    get state() {
      return entries[at].state;
    },
    pushState(state: unknown) {
      entries = [...entries.slice(0, at + 1), { href: entries[at].href, state }];
      at++;
    },
    replaceState(state: unknown) {
      entries[at] = { ...entries[at], state };
    },
    back() {
      at--;
      stack.popped(entries[at].state);
    },
  };
  const stack = makeBackStack({ history, href: () => entries[at].href, topModal: () => modal as Element | null, askToClose: (m) => asked.push(m) });
  return {
    stack,
    asked,
    back: () => history.back(),
    forward: () => {
      at++;
      stack.popped(entries[at].state);
    },
    go: (href: string) => {
      entries = [...entries.slice(0, at + 1), { href, state: { page: href } }];
      at++;
      stack.moved();
    },
    show: (m: object | null) => (modal = m),
    now: () => entries[at].href,
    state: () => entries[at].state as Record<string, unknown>,
    length: () => entries.length,
  };
}

// A window as the app opens one: closing it by Back or by × both unmount it.
function windowIn(b: ReturnType<typeof browser>, own: object | null = null) {
  const w = { open: true, id: "" };
  w.id = b.stack.opened({ close: () => ((w.open = false), b.stack.closed(w.id)), own: () => own as Element | null });
  return { ...w, isOpen: () => w.open, x: () => ((w.open = false), b.stack.closed(w.id)) };
}

describe("Back with a window open", () => {
  it("closes the window and stays on the page, then leaves", () => {
    const b = browser();
    const w = windowIn(b);
    b.back();
    expect(w.isOpen()).toBe(false);
    expect(b.now()).toBe("/system");
    b.back();
    expect(b.now()).toBe("/before");
  });

  it("keeps the router's own state in the entry", () => {
    const b = browser();
    windowIn(b);
    expect(b.state().page).toBe(1);
  });

  it("closes windows on top of each other one at a time", () => {
    const b = browser();
    const [one, two] = [windowIn(b), windowIn(b)];
    b.back();
    expect([one.isOpen(), two.isOpen()]).toEqual([true, false]);
    b.back();
    expect(one.isOpen()).toBe(false);
    expect(b.now()).toBe("/system");
  });

  it("after ×, one Back leaves the page, however many windows were opened", () => {
    const b = browser();
    for (let i = 0; i < 5; i++) windowIn(b).x();
    expect(b.length()).toBe(3);
    b.back();
    expect(b.now()).toBe("/before");
  });

  it("× on the top window: Back closes the one under it", () => {
    const b = browser();
    const [one, two] = [windowIn(b), windowIn(b)];
    two.x();
    b.back();
    expect(one.isOpen()).toBe(false);
    expect(b.now()).toBe("/system");
  });

  it("a link in the window: Back from the new page shows this one, the next Back leaves it", () => {
    const b = browser();
    windowIn(b).x();
    b.go("/fab");
    b.back();
    expect(b.now()).toBe("/system");
    b.forward();
    expect(b.now()).toBe("/fab");
    b.back();
    b.back();
    expect(b.now()).toBe("/before");
  });

  it("a window above ours (a question, the drawing editor) gets the Back, and ours stays", () => {
    const b = browser();
    const own = {};
    const w = windowIn(b, own);
    const question = {};
    b.show(question);
    b.back();
    expect(b.asked).toEqual([question]);
    expect(w.isOpen()).toBe(true);
    b.show(own);
    b.back();
    expect(w.isOpen()).toBe(false);
    expect(b.now()).toBe("/system");
  });
});
