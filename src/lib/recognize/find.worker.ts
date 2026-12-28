// Finds the part in a small camera frame (find.ts) off the page's thread, so the picture never stutters.
// Built on its own by esbuild (`npm run worker`).
import { corners, findPart, type FindAsk, type FindSay } from "./find";

addEventListener("message", (e: MessageEvent<FindAsk>) => {
  const { id, rgba, w, h, hint, aim } = e.data;
  let say: FindSay = { id, found: null, points: [] };
  try {
    const found = findPart(rgba, w, h, hint, aim);
    if (found) say = { id, found, points: corners(rgba, w, h, found.mask) };
  } catch {
    // nothing found in this frame
  }
  postMessage(say, { transfer: say.found ? [say.found.mask.buffer] : [] });
});
