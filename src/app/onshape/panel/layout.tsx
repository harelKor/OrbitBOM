import { getMember } from "@/lib/auth";
import { PanelBridge } from "./live/useBridge";
import { PanelMe } from "./PanelAccount";
import { PanelFetch } from "./PanelFetch";
import { PanelKey } from "./PanelKey";

// Every page of the Onshape panel: who it's signed in as (shown by Head), its fetch patch (plan/panel-signin.md), the
// extension's key and the page's line to the extension.
export default async function PanelLayout({ children }: LayoutProps<"/onshape/panel">) {
  const member = await getMember();
  return (
    <>
      <PanelFetch />
      <PanelKey />
      <PanelMe name={member?.name ?? null}>
        <PanelBridge>{children}</PanelBridge>
      </PanelMe>
    </>
  );
}
