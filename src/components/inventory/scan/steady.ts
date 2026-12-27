// When Scan looks by itself (Harel, 2026-12-27: "you just hold the camera"): once the picture has been
// still for a moment and isn't the one it already asked about. Asking on every frame would be slow and
// spend the day's free answers on blurs. Plain maths on small grey frames.

export const STEADY_SIZE = 32; // the frame shrunk to this square
const STILL = 7; // mean grey steps between two frames a hand still makes
const STILL_FRAMES = 4; // in a row
const NEW_SCENE = 16; // mean grey steps from the last picture asked about: something else is in view
const PLAIN = 9; // a bare wall or a covered lens is this even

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

export function steadyWatch() {
  let last: Uint8Array | null = null;
  let asked: Uint8Array | null = null;
  let still = 0;
  return {
    // True when this frame is worth asking about.
    push(frame: Uint8Array): boolean {
      still = last && meanDiff(last, frame) < STILL ? still + 1 : 0;
      last = frame;
      return still >= STILL_FRAMES && spread(frame) >= PLAIN && (!asked || meanDiff(asked, frame) >= NEW_SCENE);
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
