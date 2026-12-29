// An action the member isn't allowed to do. That is an answer, not a fault: it stays out of the
// server's error log (health/appErrors.ts), where three in an hour raise the alarm. Production hides
// a thrown error's text from the browser but passes its digest on, so the reason travels there.
const MARK = "ORBIT_REFUSED;";

export class RefusedError extends Error {
  readonly digest: string;
  readonly expected = true;
  constructor(reason: string) {
    super(reason);
    this.name = "RefusedError";
    this.digest = MARK + reason;
  }
}

export const isRefusedDigest = (digest: string | undefined): boolean => !!digest?.startsWith(MARK);

// Why it was refused, read from the error as the browser gets it; null for any other error.
export function refusedReason(err: unknown): string | null {
  const digest = typeof err === "object" && err !== null && "digest" in err ? (err as { digest: unknown }).digest : null;
  return typeof digest === "string" && isRefusedDigest(digest) ? digest.slice(MARK.length) : null;
}
