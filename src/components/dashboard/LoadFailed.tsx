// In place of a 3D view whose model couldn't be fetched (weak Wi-Fi, the server restarting).
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <>
      <span>The 3D model couldn&apos;t load. Check the connection and try again.</span>
      <button type="button" className="btn pointer-events-auto h-8 px-3 text-sm active:scale-[0.98] pointer-coarse:h-9" onClick={onRetry}>
        Retry
      </button>
    </>
  );
}
