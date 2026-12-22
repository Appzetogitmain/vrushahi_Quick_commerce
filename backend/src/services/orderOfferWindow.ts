/**
 * How long a new order stays open for accept/reject.
 *
 * Within this window, a seller or rider who opens the app after the order
 * arrived still gets the Accept/Reject popup. Override with environment
 * variables (minutes).
 */
const readMinutes = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Seller: counted from when the order was placed (status "Received")
export const SELLER_OFFER_WINDOW_MS =
  readMinutes(process.env.SELLER_ORDER_ACCEPT_WINDOW_MIN, 5) * 60 * 1000;

// Rider: counted from when the seller accepted the order
export const RIDER_OFFER_WINDOW_MS =
  readMinutes(process.env.RIDER_ORDER_ACCEPT_WINDOW_MIN, 5) * 60 * 1000;
