import { useCallback, useEffect, useRef, useState } from "react";
import { getClosedShopProducts } from "../services/api/customerProductService";

const RECHECK_MS = 20_000;

/**
 * Which of these products belong to a shop that is closed right now
 * (product id -> store name). Rechecked while the page is open and whenever the
 * customer comes back to it. The server checks again when the order is placed.
 */
export function useClosedShops(productIds: (string | undefined)[]) {
  const [closedShops, setClosedShops] = useState<Record<string, string>>({});
  const key = [...new Set(productIds.filter(Boolean))].sort().join(",");
  const latestCheck = useRef(0);

  const recheck = useCallback(async () => {
    const check = ++latestCheck.current;
    if (!key) {
      setClosedShops({});
      return;
    }
    try {
      const closed = await getClosedShopProducts(key.split(","));
      if (check === latestCheck.current) {
        setClosedShops(Object.fromEntries(closed.map((p) => [p.productId, p.storeName])));
      }
    } catch (error) {
      // Keep the last known status; the server still refuses orders for closed shops
      console.error("Failed to check shop status:", error);
    }
  }, [key]);

  useEffect(() => {
    recheck();
    const recheckIfVisible = () => {
      if (document.visibilityState === "visible") recheck();
    };
    const timer = setInterval(recheckIfVisible, RECHECK_MS);
    document.addEventListener("visibilitychange", recheckIfVisible);
    return () => {
      latestCheck.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", recheckIfVisible);
    };
  }, [recheck]);

  return { closedShops, recheck };
}
