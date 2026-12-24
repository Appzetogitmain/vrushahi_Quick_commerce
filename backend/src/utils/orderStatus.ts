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
 * Keep in step with frontend/src/utils/orderStatus.ts
 */
export const canChangeOrderStatus = (from: string, to: string): boolean => {
  if (from === "Delivered") return to === "Returned";
  if (from === "Returned") return to === "Delivered";
  if (from === "Cancelled" || from === "Rejected") return false;
  if (to === "Cancelled" || to === "Rejected") return true;
  return STAGES.indexOf(to) > STAGES.indexOf(from);
};

export const getStatusChangeError = (from: string, to: string): string => {
  if (from === to) return `Order is already ${to}`;
  if (from === "Delivered") return "A delivered order can only be changed to Returned";
  if (from === "Returned") return "A returned order can only be changed to Delivered";
  if (from === "Cancelled" || from === "Rejected") return `This order is ${from} and cannot be changed`;
  if (to === "Returned") return "Only a delivered order can be returned";
  return `Order is already ${from} and cannot go back to ${to}`;
};

/**
 * Save an order only if its status is still the one that was checked.
 * Returns false when someone else changed it in the meantime.
 */
export const saveIfStatusIs = async (order: any, expectedStatus: string): Promise<boolean> => {
  order.$where = { status: expectedStatus };
  try {
    await order.save();
    return true;
  } catch (error: any) {
    if (error?.name === "DocumentNotFoundError" || error?.name === "VersionError") return false;
    throw error;
  } finally {
    order.$where = undefined;
  }
};
