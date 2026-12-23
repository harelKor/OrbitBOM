// Loaded into the step site's own Node processes (site.mjs, load.ts): every request to any
// onshape.com address goes to the stand-in on this computer instead, so Onshape is never called.
const base = process.env.STEP_STAND_IN;
if (base && process.env.NODE_ENV !== "production") {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    if (!/(^|\.)onshape\.com$/i.test(url.hostname)) return real(input, init);
    const to = `${base}/onshape${url.pathname}${url.search}`;
    return typeof input === "string" || input instanceof URL ? real(to, init) : real(new Request(to, input), init);
  };
  globalThis.__stepSite = true;
}
