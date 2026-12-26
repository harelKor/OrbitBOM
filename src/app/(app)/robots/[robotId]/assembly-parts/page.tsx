import { redirect } from "next/navigation";

// The list moved into the Assembly page's Parts list (Harel, 2026-12-25); old links land there.
export default async function AssemblyPartsPage({ params }: { params: Promise<{ robotId: string }> }) {
  redirect(`/robots/${(await params).robotId}/assembly`);
}
