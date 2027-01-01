import { notFound } from "next/navigation";
import { SandboxLinks } from "./SandboxLinks";

// The extension's Links page on a made-up document (plan/onshape-extension.md), since it only runs inside Onshape.
// Development only, no sign-in, nothing is sent anywhere.
export default function DevLinksPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SandboxLinks />;
}
