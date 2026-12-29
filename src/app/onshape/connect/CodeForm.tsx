"use client";

import { useActionState } from "react";
import { approveCode } from "./actions";

export function CodeForm() {
  const [error, action, pending] = useActionState(approveCode, null);
  return (
    <form action={action} className="space-y-3">
      <input
        name="code"
        required
        autoFocus
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        maxLength={12}
        placeholder="XXXX-XXXX"
        aria-label="Code from the panel"
        className="input h-12 w-full text-center font-mono text-2xl tracking-[0.2em] uppercase tabular-nums"
      />
      {error && <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>}
      <button className="btn-primary min-h-11 w-full active:scale-[0.98]" disabled={pending}>
        {pending ? "Checking…" : "Sign in to the panel"}
      </button>
    </form>
  );
}
