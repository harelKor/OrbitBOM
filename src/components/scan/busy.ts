// A camera is scanning: the background reading of part shapes (viewer/partLooks.ts) leaves Scan's eye to it.
let cameras = 0;
export const scanBusy = () => cameras > 0;
// Call it when the camera opens; what it returns, when it closes.
export function holdEye(): () => void {
  cameras++;
  let held = true;
  return () => {
    if (held) cameras--;
    held = false;
  };
}
