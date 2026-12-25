import { notFound } from "next/navigation";
import { isUuid } from "@/lib/uuid";
import { PitScreen } from "../PitScreen";

export const metadata = { title: "Pit · OrbitParts" };

export default async function PitEventPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  if (!isUuid(eventId)) notFound();
  return <PitScreen eventId={eventId} />;
}
