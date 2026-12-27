// The camera Scan looks through: the back one on a phone. The sandbox (/dev/scan) puts a moving picture
// in its place, as the desktop app's browser has no camera.

declare global {
  interface Window {
    scanCamera?: () => Promise<MediaStream>;
  }
}

export const openCamera = (): Promise<MediaStream> =>
  process.env.NODE_ENV !== "production" && window.scanCamera
    ? window.scanCamera()
    : navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false });
