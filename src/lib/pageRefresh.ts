// Refreshes the page after saves, only once the server answers. Next turns a refresh that can't get
// through into a full page load, and the service worker answers that with its saved copy: a count
// just saved jumped back to the old one, and was tapped in again (audit 2026-12-24, UI-2).
const BURST_MS = 700; // after the last tap of a burst answered
const RETRY_MS = [3000, 5000, 10_000, 20_000, 30_000];

type Deps = {
  answers: () => Promise<boolean>;
  behind: (state: false | "saved" | "unsure") => void; // the page waits to be read again (connection.ts)
};

export function pageRefresher({ answers, behind }: Deps) {
  let burst: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let waiting: { hold: () => void; done: () => void }[] = [];
  let refresh = () => {};
  let unsure = false; // a save lost its answer since the page was last read
  let round = 0; // a newer attempt takes over from the one still asking

  async function attempt(tries: number): Promise<boolean> {
    const mine = ++round;
    clearTimeout(retry);
    retry = undefined;
    const up = await answers();
    if (mine !== round) return up;
    if (up) unsure = false;
    behind(up ? false : unsure ? "unsure" : "saved");
    if (up) refresh();
    else retry = setTimeout(() => void attempt(tries + 1), RETRY_MS[Math.min(tries, RETRY_MS.length - 1)]);
    return up;
  }

  return {
    // Ends when the page is being read again, or, with no answer, after `hold` kept the change on
    // screen; the page is then refreshed as soon as the server answers.
    afterBurst(to: () => void, hold: () => void): Promise<void> {
      refresh = to;
      return new Promise((done) => {
        waiting.push({ hold, done });
        clearTimeout(burst);
        burst = setTimeout(async () => {
          const all = waiting;
          waiting = [];
          const up = await attempt(0);
          for (const w of all) {
            if (!up) w.hold();
            w.done();
          }
        }, BURST_MS);
      });
    },
    // A save whose answer never came: show what the server really has, once it answers.
    whenUp(to: () => void) {
      refresh = to;
      unsure = true;
      void attempt(0);
    },
    // The browser says the network is back: don't wait for the next try.
    again() {
      if (retry !== undefined) void attempt(0);
    },
  };
}
