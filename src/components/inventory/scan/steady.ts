// When Scan looks by itself (Harel, 2026-12-27: "you just hold the camera"): once the picture has been
// still for a moment and isn't the one it already asked about. Asking on every frame would be slow and
// spend the day's free answers on blurs. Plain maths on small grey frames.

export const STEADY_SIZE = 32; // the frame shrunk to this square
const STILL = 7; // mean grey steps between two frames a hand still makes
const STILL_FRAMES = 4; // in a row
const NEW_SCENE = 16; // mean grey steps from the last picture asked about: something else is in view
const PLAIN = 9; // a bare wall or a covered lens is this even
// A small part on a clean table hardly moves the average, so the squares that stand out most are looked at too: a
// 3 cm bearing covers about this many of them.
const SPOT = 32;
const SPOT_OUT = 30; // grey steps it stands out from the table
const SPOT_NEW = 45; // ...and that changed when another part was put there

const meanDiff = (a: Uint8Array, b: Uint8Array) => {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
};
function spread(a: Uint8Array) {
  let sum = 0;
  for (const v of a) sum += v;
  const mean = sum / a.length;
  let dev = 0;
  for (const v of a) dev += Math.abs(v - mean);
  return dev / a.length;
}

const most = (diffs: number[]) => diffs.sort((a, b) => b - a).slice(0, SPOT).reduce((a, b) => a + b, 0) / SPOT;
function standsOut(a: Uint8Array) {
  const mid = Uint8Array.from(a).sort()[a.length >> 1];
  return most(Array.from(a, (v) => Math.abs(v - mid)));
}
const spotDiff = (a: Uint8Array, b: Uint8Array) => most(Array.from(a, (v, i) => Math.abs(v - b[i])));

export function steadyWatch() {
  let last: Uint8Array | null = null;
  let asked: Uint8Array | null = null;
  let still = 0;
  return {
    // True when this frame is worth asking about.
    push(frame: Uint8Array): boolean {
      still = last && meanDiff(last, frame) < STILL ? still + 1 : 0;
      last = frame;
      if (still < STILL_FRAMES) return false;
      if (spread(frame) < PLAIN && standsOut(frame) < SPOT_OUT) return false;
      return !asked || meanDiff(asked, frame) >= NEW_SCENE || spotDiff(asked, frame) >= SPOT_NEW;
    },
    asked() {
      asked = last;
    },
    reset() {
      last = asked = null;
      still = 0;
    },
  };
}
