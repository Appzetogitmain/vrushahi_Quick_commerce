// Order stages from first to last. "Pending" is an online order that is not paid yet.
const STAGES = [
  "Pending",
  "Received",
  "Accepted",
  "Processed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
];

/**
 * An order only moves forward. Until delivery it can also be cancelled or rejected.
 * After delivery it can only be returned, and a return can go back to delivered.
 * Keep in step with backend/src/utils/orderStatus.ts
 */
export const canChangeOrderStatus = (from: string, to: string): boolean => {
  if (from === "Delivered") return to === "Returned";
  if (from === "Returned") return to === "Delivered";
  if (from === "Cancelled" || from === "Rejected") return false;
  if (to === "Cancelled" || to === "Rejected") return true;
  return STAGES.indexOf(to) > STAGES.indexOf(from);
};
