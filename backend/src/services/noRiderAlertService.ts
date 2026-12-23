import mongoose from "mongoose";
import Order from "../models/Order";
import Admin from "../models/Admin";
import { sendNotification } from "./notificationService";
import { RIDER_OFFER_WINDOW_MS } from "./orderOfferWindow";

export type NoRiderReason = "none_nearby" | "all_busy" | "all_declined" | "not_accepted";

const REASON_TEXT: Record<NoRiderReason, string> = {
  none_nearby: "No online rider is near the store.",
  all_busy: "All riders near the store are busy.",
  all_declined: "Every rider near the store declined it.",
  not_accepted: "No rider accepted it in time.",
};

// Don't alert about orders older than this (e.g. after the server was down)
const MAX_ALERT_AGE_MS = 2 * 60 * 60 * 1000;

const NO_RIDER = { $or: [{ deliveryBoy: { $exists: false } }, { deliveryBoy: null }] };

/**
 * Tell every admin that an accepted order has no rider, so they can assign one
 * or cancel it. Sent once per order.
 */
export async function alertAdminsNoRider(orderId: string, reason: NoRiderReason): Promise<boolean> {
  try {
    // Claim the alert atomically so it is never sent twice
    const order = await (Order as mongoose.Model<any>).findOneAndUpdate(
      { _id: orderId, status: "Accepted", noRiderAlertAt: { $exists: false }, ...NO_RIDER },
      { $set: { noRiderAlertAt: new Date(), noRiderReason: REASON_TEXT[reason] } },
      { new: true },
    );
    if (!order) return false;

    const admins = await (Admin as mongoose.Model<any>).find().select("_id").lean();
    const results = await Promise.allSettled(
      admins.map((admin: any) =>
        sendNotification(
          "Admin",
          String(admin._id),
          "Rider needed for an order",
          `Order #${order.orderNumber}: ${REASON_TEXT[reason]} Assign a rider or cancel the order.`,
          {
            type: "Warning",
            link: `/admin/orders/${orderId}`,
            actionLabel: "Assign or cancel",
            priority: "Urgent",
          },
        ),
      ),
    );
    results.forEach((r) => {
      if (r.status === "rejected") console.error("Failed to alert an admin:", r.reason);
    });
    return true;
  } catch (error) {
    console.error(`Error alerting admins about order ${orderId}:`, error);
    return false;
  }
}

/** Alert admins about orders whose rider offer ran out with nobody accepting */
export async function alertExpiredRiderOffers(): Promise<void> {
  const now = Date.now();
  const orders = await (Order as mongoose.Model<any>)
    .find({
      status: "Accepted",
      isParent: { $ne: true },
      noRiderAlertAt: { $exists: false },
      sellerAcceptedAt: {
        $gte: new Date(now - MAX_ALERT_AGE_MS),
        $lte: new Date(now - RIDER_OFFER_WINDOW_MS),
      },
      ...NO_RIDER,
    })
    .select("_id")
    .lean();
  for (const order of orders as any[]) {
    await alertAdminsNoRider(String(order._id), "not_accepted");
  }
}
