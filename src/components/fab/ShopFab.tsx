"use client";

import Link from "next/link";
import { useMode } from "@/components/shell/ModeContext";
import { Icon } from "@/components/ui/Icon";
import { Segmented } from "@/components/ui/Segmented";
import { useStoredChoice } from "@/components/ui/useStoredChoice";
import { FabHeading, FabView } from "./FabView";
import { WorkView } from "./work/WorkView";

// Shop Fab has two views (plan/shop-fab-work.md): Work, for whoever stands at a machine, and Plan,
// the whole queue by status, for whoever hands work out. The Build Team opens on Work, everyone
// else on Plan; the phone or computer remembers what was picked.
const VIEWS = ["work", "plan"] as const;

export function ShopFab({ robotName, ...props }: { robotName: string } & React.ComponentProps<typeof FabView>) {
  const { mode } = useMode();
  const [view, setView] = useStoredChoice(`orbit-shop-fab-${mode}`, VIEWS, mode === "build" ? "work" : "plan");
  return (
    <div className="group/shop space-y-5">
      {/* An open job has the phone's whole screen. */}
      <div className="flex items-end justify-between gap-3 group-has-[[data-job]]/shop:max-lg:hidden">
        <FabHeading robotName={robotName} plain={view === "work"} />
        <Segmented
          label="Shop Fab for"
          value={view}
          onChange={setView}
          options={[
            { value: "work", label: "Work" },
            { value: "plan", label: "Plan" },
          ]}
        />
      </div>
      {view === "work" ? <WorkView parts={props.parts} batches={props.batches} robotId={props.robotId} inventory={props.inventory} isAdmin={props.isAdmin} me={props.me} /> : <FabView {...props} />}
      {view === "plan" && (
        <Link href={`/robots/${props.robotId}/fab/stickers`} className="btn">
          <Icon name="printer" />
          Machine stickers
        </Link>
      )}
    </div>
  );
}
