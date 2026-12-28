// The camera Scan looks through: the back one on a phone. The sandbox (/dev/scan) puts a moving picture
// in its place, as the desktop app's browser has no camera.

declare global {
  interface Window {
    scanCamera?: () => Promise<MediaStream>;
  }
}

// The lens sharpened on a point of the picture (0..1), where the phone lets a page do that: Chrome on many Androids,
// not an iPhone. Then back to following by itself.
const FOCUS_MS = 3000;
let following = 0;
export function focusOn(stream: MediaStream | null, at: { x: number; y: number }) {
  const track = stream?.getVideoTracks()[0];
  const can = (track?.getCapabilities?.() ?? {}) as { focusMode?: string[]; pointsOfInterest?: unknown };
  if (!track || !can.focusMode?.length) return;
  const ask = (o: object) => track.applyConstraints({ advanced: [o as MediaTrackConstraintSet] }).catch(() => {});
  const mode = ["single-shot", "continuous"].find((m) => can.focusMode!.includes(m));
  if (!mode) return;
  void ask({ focusMode: mode, ...(can.pointsOfInterest ? { pointsOfInterest: [at] } : {}) });
  clearTimeout(following);
  if (mode !== "continuous" && can.focusMode.includes("continuous")) following = window.setTimeout(() => track.readyState === "live" && void ask({ focusMode: "continuous" }), FOCUS_MS);
}

export const openCamera = (): Promise<MediaStream> =>
  process.env.NODE_ENV !== "production" && window.scanCamera
    ? window.scanCamera()
    : navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
