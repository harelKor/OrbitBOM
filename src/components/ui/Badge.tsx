// A small tag that says something (not a button: tappable tags are Chip). One look for every tag in
// the app (Harel, 2026-12-31): the tone says what kind of news it is, never a hand-picked colour.
//   ok = done / good, warn = needs someone, bad = blocks work or failed, info = for your information,
//   neutral = a plain label, accent = ours / picked.
// `solid` is for tags over pictures, where a soft fill would vanish into the photo.
export type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "accent";

const SOFT: Record<Tone, string> = {
  ok: "bg-ok/12 text-ok ring-ok/30",
  warn: "bg-warn/12 text-warn ring-warn/35",
  bad: "bg-bad/12 text-bad ring-bad/30",
  info: "bg-info/12 text-info ring-info/30",
  neutral: "bg-raised text-muted ring-line-strong",
  accent: "bg-accent/10 text-accent ring-accent/30",
};

const SOLID: Record<Tone, string> = {
  ok: "bg-emerald-700 text-white ring-black/10",
  warn: "bg-amber-400 text-amber-950 ring-black/10",
  bad: "bg-rose-600 text-white ring-black/10",
  info: "bg-sky-700 text-white ring-black/10",
  neutral: "bg-black/65 text-white ring-white/10",
  accent: "bg-accent text-white ring-black/10",
};

export const badgeClass = (tone: Tone, solid = false, size: "xs" | "sm" | "md" = "sm") =>
  `inline-flex max-w-full items-center gap-1 rounded-full font-semibold whitespace-nowrap ring-1 ring-inset ${
    size === "md" ? "px-2.5 py-0.5 text-xs" : size === "xs" ? "px-1.5 py-px text-[0.6875rem] leading-4" : "px-2 py-0.5 text-[0.6875rem]"
  } ${(solid ? SOLID : SOFT)[tone]}`;

export function Badge({
  tone = "neutral",
  solid = false,
  size = "sm",
  className = "",
  children,
  ...rest
}: { tone?: Tone; solid?: boolean; size?: "xs" | "sm" | "md" } & React.HTMLAttributes<HTMLSpanElement>) {
  return (
    <span {...rest} className={`${badgeClass(tone, solid, size)} ${className}`}>
      {children}
    </span>
  );
}
