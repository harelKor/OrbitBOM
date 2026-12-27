import { shrink } from "./frame";

// A code in the camera's picture: the browser's own reader where it has one (Android Chrome), else ours
// in a worker (lib/recognize/codes.worker.ts).

const OWN_MS = 250;
const OURS_MS = 300;
const SEND = 1280;

type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> };
type DetectorClass = { new (o: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

export async function readCodes(video: HTMLVideoElement, onCode: (code: string) => void, stopped: () => boolean) {
  const Native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const formats = Native ? await Native.getSupportedFormats().catch(() => []) : [];
  if (stopped()) return;
  let find: () => Promise<string | null | undefined>;
  let end = () => {};
  if (Native && formats.length) {
    const detector = new Native({ formats });
    find = async () => (await detector.detect(video).catch(() => []))[0]?.rawValue;
  } else {
    const worker = new Worker("/scan/codes.js");
    const canvas = document.createElement("canvas");
    let answer: (code: string | null) => void = () => {};
    let broken = false;
    worker.onmessage = (e: MessageEvent<string | null>) => answer(e.data);
    worker.onerror = () => {
      broken = true;
      answer(null);
    };
    end = () => worker.terminate();
    find = () =>
      new Promise((done) => {
        const c = broken ? null : shrink(video, SEND, canvas);
        if (!c) return done(null);
        answer = done;
        const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
        worker.postMessage({ rgba: data, w: c.width, h: c.height }, [data.buffer]);
      });
  }
  const wait = formats.length ? OWN_MS : OURS_MS;
  while (!stopped()) {
    // A code read just as the picture was frozen for a result is too late.
    const code = video.paused ? null : await Promise.race([find(), new Promise<null>((r) => setTimeout(() => r(null), 4000))]);
    if (stopped()) break;
    if (code && !video.paused) onCode(code);
    await new Promise((r) => setTimeout(r, wait));
  }
  end();
}
