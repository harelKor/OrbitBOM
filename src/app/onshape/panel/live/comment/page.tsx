import type { Metadata } from "next";
import { BesidePin } from "./BesidePin";

export const metadata: Metadata = { title: "Comment in Onshape · OrbitParts" };

// A comment beside its pin on the model, in a frame of its own that the extension keeps there.
export default function BesidePinPage() {
  return <BesidePin />;
}
