"use client";

import { useTransition } from "react";
import { LocalTime } from "@/components/ui/LocalTime";
import { toast } from "@/components/ui/Toaster";
import { askConfirm } from "@/components/ui/useConfirm";
import { safeAction } from "@/lib/safeAction";

export type ClaudeLink = { id: string; member: string; label: string | null; lastUsedAt: string | null };

// Admins: every member's connector link for Claude (Profile → Use OrbitParts from Claude). A link
// works as its member for whoever holds it, so one that got out can be ended here.
export function ClaudeLinks({ links, revoke }: { links: ClaudeLink[]; revoke: (id: string) => Promise<void> }) {
  const [pending, start] = useTransition();
  return (
    <ul className="panel divide-y divide-line">
      {links.map((l) => (
        <li key={l.id} className="flex items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <div dir="auto" translate="no" className="truncate font-medium">{l.member}</div>
            <div className="truncate text-sm text-muted">
              {l.label ? <span dir="auto" translate="no">{l.label}</span> : <span>Connector link</span>}
              {" · "}
              {l.lastUsedAt ? (
                <>
                  <span>Last used</span> <LocalTime at={l.lastUsedAt} style="day" />
                </>
              ) : (
                <span>Never used</span>
              )}
            </div>
          </div>
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={async () => {
              if (!(await askConfirm({ title: "Revoke this link?", body: "Claude stops working with it at once.", confirm: "Revoke", danger: true }))) return;
              start(async () => {
                const r = await safeAction(async (): Promise<{ error?: string }> => {
                  await revoke(l.id);
                  return {};
                });
                if (r.error) toast(r.error, true);
              });
            }}
          >
            Revoke
          </button>
        </li>
      ))}
    </ul>
  );
}
