"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Dialog } from "@/components/Dialog";
import { Icon } from "@/components/ui/Icon";
import { toast } from "@/components/ui/Toaster";
import { matchNames } from "@/lib/members/nameMatch";
import { safeAction } from "@/lib/safeAction";
import { setMemberPhoto } from "./photo-actions";
import { squarePhoto } from "./squarePhoto";

type Row = { name: string; file: File; url: string; to: string | null };

// Many members' pictures at once (Harel, 2027-01-02): each file is matched to a member by its name, Hebrew
// or English; the admin sees them all and corrects any before saving.
export function AddPictures({ members }: { members: { id: string; name: string }[] }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [done, setDone] = useState<number | null>(null);
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const choose = (files: FileList | null) => {
    const list = [...(files ?? [])].filter((f) => f.type.startsWith("image/"));
    if (!list.length) return;
    const names = list.map((f) => f.name.replace(/\.[^.]+$/, ""));
    const to = matchNames(names, members);
    const next = list.map((file, i) => ({ name: names[i], file, url: URL.createObjectURL(file), to: to[i] }));
    urls.current.push(...next.map((r) => r.url));
    // The ones nobody was found for come last: most are people who aren't in the app.
    setRows(next.sort((a, b) => Number(!a.to) - Number(!b.to) || a.name.localeCompare(b.name)));
  };
  const given = rows?.filter((r) => r.to) ?? [];
  const twice = given.length !== new Set(given.map((r) => r.to)).size;

  const save = async () => {
    setDone(0);
    let failed: string | null = null;
    let saved = 0;
    for (const r of given) {
      const res = await safeAction(async () => setMemberPhoto(r.to!, await squarePhoto(r.file)));
      if (res.error) failed = res.error;
      else setDone(++saved);
    }
    setDone(null);
    if (failed) toast(failed, true);
    else toast(`${saved} picture${saved === 1 ? "" : "s"} saved.`);
    if (saved) router.refresh();
    if (!failed) setRows(null);
  };

  return (
    <>
      <button type="button" className="btn gap-1.5" onClick={() => input.current?.click()}>
        <Icon name="image" className="h-4 w-4" />
        Add pictures
      </button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = "";
        }}
      />
      {rows && (
        <Dialog open onClose={() => done === null && setRows(null)} title="Members' pictures" wide>
          <p className="mb-3 text-sm text-muted">Each picture goes to the member its file is named after. Check them, then save.</p>
          <ul className="divide-y divide-line">
            {rows.map((r, i) => (
              <li key={r.url} className={`flex items-center gap-3 py-2 ${r.to ? "" : "opacity-60"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a file on this device */}
                <img src={r.url} alt="" className="h-11 w-11 shrink-0 rounded-full object-cover" />
                <span translate="no" dir="auto" className="min-w-0 flex-1 truncate text-sm">{r.name}</span>
                <select
                  className="input w-44 shrink-0"
                  aria-label={`Whose picture is ${r.name}`}
                  disabled={done !== null}
                  value={r.to ?? ""}
                  onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, to: e.target.value || null } : x)))}
                >
                  <option value="">Skip</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id} translate="no">
                      {m.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <div className="sticky bottom-0 mt-3 flex items-center justify-end gap-3 border-t border-line bg-surface pt-3">
            {twice && <span className="mr-auto text-sm text-bad">Two pictures go to the same member.</span>}
            <button type="button" className="btn-primary" disabled={!given.length || twice || done !== null} onClick={save}>
              {done !== null ? `Saving ${done} of ${given.length}…` : `Save ${given.length} picture${given.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
