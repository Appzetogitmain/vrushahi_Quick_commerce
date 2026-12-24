import mongoose from "mongoose";
import Order from "../models/Order";
import Admin from "../models/Admin";
import { sendNotification } from "./notificationService";

export type NoRiderReason = "none_nearby" | "all_busy" | "all_declined" | "not_accepted";

const REASON_TEXT: Record<NoRiderReason, string> = {
  none_nearby: "No online rider is within the search radius.",
  all_busy: "All riders within the search radius are busy.",
  all_declined: "Every rider who was offered it declined.",
  not_accepted: "No rider accepted it in time.",
};

/** Orders no rider has yet */
export const NO_RIDER = { $or: [{ deliveryBoy: { $exists: false } }, { deliveryBoy: null }] };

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
