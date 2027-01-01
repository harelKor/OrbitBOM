"use client";

export const Close = ({ onClose }: { onClose: () => void }) => (
  <button onClick={onClose} aria-label="Close" title="Close" className="ms-auto size-7 shrink-0 rounded-md text-base leading-none text-muted hover:bg-raised">
    ×
  </button>
);
