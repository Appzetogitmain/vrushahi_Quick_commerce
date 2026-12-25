import { useEffect, useRef } from "react";

/**
 * Calls refresh every intervalMs while the page is visible, and as soon as the
 * user comes back to it.
 */
export function useAutoRefresh(refresh: () => unknown, intervalMs: number, enabled = true) {
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  });

  useEffect(() => {
    if (!enabled) return;
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") latestRefresh.current();
    };
    const timer = setInterval(refreshIfVisible, intervalMs);
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfVisible);
    };
  }, [intervalMs, enabled]);
}
