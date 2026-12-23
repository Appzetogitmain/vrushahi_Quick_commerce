/**
 * How long a new order stays open for accept/reject.
 *
 * Within this window, a seller who opens the app after the order arrived still
 * gets the Accept/Reject popup. Override with an environment variable
 * (minutes). The rider's time is set by the admin (riderAcceptMinutes).
 */
const readMinutes = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Seller: counted from when the order was placed (status "Received")
export const SELLER_OFFER_WINDOW_MS =
  readMinutes(process.env.SELLER_ORDER_ACCEPT_WINDOW_MIN, 5) * 60 * 1000;
