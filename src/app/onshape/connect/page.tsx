import { requireMember } from "@/lib/auth";
import { CloseWindow } from "./CloseWindow";
import { CodeForm } from "./CodeForm";

// The window the Onshape panel opens: the member, signed in here with Google as usual, types the
// code the panel shows (plan/panel-signin.md). The link carries no code, so a link someone else
// sends can't sign them in.
export default async function ConnectPanelPage({ searchParams }: { searchParams: Promise<{ done?: string }> }) {
  const member = await requireMember();
  const { done } = await searchParams;

  return (
    <main className="mx-auto max-w-sm space-y-4 p-8 text-center">
      <h1 className="text-xl font-semibold">OrbitParts in Onshape</h1>
      {done ? (
        <>
          <p className="text-sm text-fg-2">Signed in. You can close this window.</p>
          <CloseWindow />
        </>
      ) : (
        <>
          <p className="text-sm text-fg-2">
            Type the code the OrbitParts panel in Onshape shows to sign it in as <b translate="no">{member.name}</b>.
          </p>
          <CodeForm />
          <p className="text-xs text-muted">Only type a code your own Onshape panel shows on this screen. Never one someone sent you.</p>
        </>
      )}
    </main>
  );
}
