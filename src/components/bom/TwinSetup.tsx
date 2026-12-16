import { Suspense } from "react";
import { getMember } from "@/lib/auth";
import { hasCapability } from "@/lib/mode";
import { twinOffer } from "@/lib/parts/twinSetup";
import { TwinSetupCard } from "./TwinSetupCard";

// Copy setup from Robot B (plan/onshape-branches.md, Harel 2026-12-16), on the system page and the
// Onshape panel's home. Nothing for systems without a twin on another branch, or for members who
// can't set parts up. Streams in on its own, so the page never waits for it.
export function TwinSetup({ systemId }: { systemId: string }) {
  return (
    <Suspense fallback={null}>
      <TwinSetupLoaded systemId={systemId} />
    </Suspense>
  );
}

async function TwinSetupLoaded({ systemId }: { systemId: string }) {
  const [member, can] = await Promise.all([getMember(), hasCapability("classify")]);
  if (!member || !can) return null;
  // An extra on the page: a failed read hides it instead of turning the page into the error page.
  const offer = await twinOffer(systemId, member.id).catch((err) => {
    console.error("Copy setup offer failed", err instanceof Error ? err.message : err);
    return null;
  });
  // Rendered while the twin exists, even with nothing left to copy, so the card keeps its
  // "Copied" line and Undo through the refresh that follows a copy.
  return offer && <TwinSetupCard systemId={systemId} offer={offer} />;
}
