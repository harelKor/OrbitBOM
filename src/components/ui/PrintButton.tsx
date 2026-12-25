"use client";

import { Icon } from "./Icon";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="btn-primary min-h-11 px-5 text-base">
      <Icon name="printer" className="h-5 w-5" />
      Print
    </button>
  );
}
