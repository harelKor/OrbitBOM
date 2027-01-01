// A camera is scanning: the background reading of part shapes (viewer/partShapes.ts) waits for it.
let cameras = 0;
export const scanBusy = () => cameras > 0;
// Call it when the camera opens; what it returns, when it closes.
export function holdScan(): () => void {
  cameras++;
  let held = true;
  return () => {
    if (held) cameras--;
    held = false;
  };
}
