import type { Metadata } from "next";
import { LiveStrip } from "./LiveStrip";

export const metadata: Metadata = { title: "In Onshape · OrbitParts" };

// The line OrbitParts shows over Onshape's 3D view, in a frame the team's extension makes (extension/,
// plan/onshape-extension.md). Everything the member sees or types is here, so it changes with a deploy: the
// extension only says what's picked and draws the dots and pins it's told to.
export default function LivePage() {
  return <LiveStrip />;
}
