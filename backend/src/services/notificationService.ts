// @ts-nocheck
import { getCustomerRefund } from "../utils/refund";
import mongoose from "mongoose";
import Notification from "../models/Notification";
import Admin from "../models/Admin";
import Seller from "../models/Seller";
import Customer from "../models/Customer";
import Delivery from "../models/Delivery";
import AppSettings from "../models/AppSettings";
import { globalIO } from "../socket/socketService";

import { sendNotificationToUser } from "../utils/pushNotificationHelper";
import { getOrderNumber } from "../utils/orderNumber";

/**
 * Format notification for socket payload
 */
const formatNotificationForSocket = (notification: any) => ({
  _id: notification._id,
  title: notification.title,
  message: notification.message,
  type: notification.type,
  link: notification.link,
  actionLabel: notification.actionLabel,
  isRead: notification.isRead,
  createdAt: notification.createdAt
});

/**
 * Send notification to specific user
 */
export const sendNotification = async (
  recipientType: "Admin" | "Seller" | "Customer" | "Delivery",
  recipientId: string,
  title: string,
  message: string,
  options?: {
    type?:
      | "Info"
      | "Success"
      | "Warning"
      | "Error"
      | "Order"
      | "Payment"
      | "System";
    link?: string;
    actionLabel?: string;
    priority?: "Low" | "Medium" | "High" | "Urgent";
    expiresAt?: Date;
  }
) => {
  const notification = await Notification.create({
    recipientType,
    recipientId,
    title,
    message,
    type: options?.type || "Info",
    link: options?.link,
    actionLabel: options?.actionLabel,
    priority: options?.priority || "Medium",
    expiresAt: options?.expiresAt,
    isRead: false,
  });

  const payload = formatNotificationForSocket(notification);

  // Emit socket event based on recipient type
  if (globalIO) {
    if (recipientType === "Admin") {
      globalIO.to(`admin-notifications-${recipientId}`).emit("new-admin-notification", payload);
    } else if (recipientType === "Customer") {
      globalIO.to(`customer-notifications-${recipientId}`).emit("new-customer-notification", payload);
    } else if (recipientType === "Seller") {
      globalIO.to(`seller-${recipientId}`).emit("new-seller-notification", payload);
    } else if (recipientType === "Delivery") {
      globalIO.to(`delivery-${recipientId}`).emit("new-delivery-notification", payload);
    }
  }

  // Dispatch push notification asynchronously
  sendNotificationToUser(
    recipientId,
    {
      title,
      body: message,
      data: {
        type: options?.type || "Info",
        notificationId: notification._id.toString(),
        link: options?.link || "",
      },
    },
    recipientType
  ).catch((err) => {
    console.error(`[NotificationService] Error sending push to ${recipientType} ${recipientId}:`, err);
  });

  return notification;
};

/**
 * Send notification to all users of a type
 */
export const sendBroadcastNotification = async (
  recipientType: "Admin" | "Seller" | "Customer" | "Delivery",
  title: string,
  message: string,
  options?: {
    type?:
      | "Info"
      | "Success"
      | "Warning"
      | "Error"
      | "Order"
      | "Payment"
      | "System";
    link?: string;
    actionLabel?: string;
    priority?: "Low" | "Medium" | "High" | "Urgent";
    expiresAt?: Date;
  }
) => {
  // Get all users of the specified type
  let userIds: string[] = [];

  switch (recipientType) {
    case "Admin":
      const admins = await Admin.find().select("_id");
      userIds = admins.map((a) => a._id.toString());
      break;
    case "Seller":
      const sellers = await Seller.find().select("_id");
      userIds = sellers.map((s) => s._id.toString());
      break;
    case "Customer":
      const customers = await Customer.find().select("_id");
      userIds = customers.map((c) => c._id.toString());
      break;
    case "Delivery":
      const deliveries = await Delivery.find().select("_id");
      userIds = deliveries.map((d) => d._id.toString());
      break;
  }

  // Each admin gets their own saved notification, socket event and push
  if (recipientType === "Admin") {
    return Promise.all(
      userIds.map((userId) => sendNotification("Admin", userId, title, message, options))
    );
  }

  // Create notifications for all users
  const notifications = await Promise.all(
    userIds.map((userId) =>
      Notification.create({
        recipientType,
        recipientId: userId,
        title,
        message,
        type: options?.type || "Info",
        link: options?.link,
        actionLabel: options?.actionLabel,
        priority: options?.priority || "Medium",
        expiresAt: options?.expiresAt,
        isRead: false,
      })
    )
  );

  // Emit broadcast socket event
  if (notifications.length > 0 && globalIO) {
    const payload = formatNotificationForSocket(notifications[0]);
    if (recipientType === "Customer") {
      globalIO.emit("new-customer-notification", payload);
    }
  }

  return notifications;
};

/**
 * Send order status notification
 */
export const sendOrderStatusNotification = async (
  orderId: string,
  customerId: string,
  status: string
) => {
  // Same order number(s) the customer sees in their orders list. A multi-store
  // order is listed there as one order per store.
  const order: any = await mongoose
    .model("Order")
    .findById(orderId)
    .select("orderNumber isParent childOrders total adminRefundStatus adminRefundAmount")
    .populate("childOrders", "orderNumber")
    .lean()
    .catch(() => null);
  const listedOrders = order?.isParent && order.childOrders?.length ? order.childOrders : [order || orderId];
  const orderNumbers = listedOrders.map((o: any) => `#${getOrderNumber(o)}`).join(", ");
  const orderLabel = `${listedOrders.length > 1 ? "Orders" : "Order"} ${orderNumbers}`;

  const refund = getCustomerRefund(order);
  const refundText = refund ? ` ₹${refund.amount.toFixed(2)} will be refunded to you.` : "";

  const statusMessages: Record<string, { title: string; message: string }> = {
    Received: {
      title: "Order Placed Successfully",
      message: "Your order has been placed and received by the store.",
    },
    Accepted: {
      title: "Order Accepted",
      message: "The store has accepted your order and is preparing the items.",
    },
    Processed: {
      title: "Order Processed",
      message: "Your order has been processed and is ready for pickup.",
    },
    "Picked up": {
      title: "Order Picked Up",
      message: "Delivery partner has picked up your order and is heading your way!",
    },
    Shipped: {
      title: "Order Shipped",
      message: "Your order has been shipped and is on its way!",
    },
    "Out for Delivery": {
      title: "Out for Delivery",
      message: "Your order is out for delivery and will reach you shortly.",
    },
    Delivered: {
      title: "Order Delivered 🎉",
      message: "Your order has been delivered successfully. Enjoy your items!",
    },
    Cancelled: {
      title: "Order Cancelled",
      message: `Your order has been cancelled.${refundText}`,
    },
    Rejected: {
      title: "Order Cancelled",
      message: `Unfortunately, your order could not be accepted by the store.${refundText}`,
    },
  };

  const statusInfo = statusMessages[status] || {
    title: `Order ${status}`,
    message: `Your order status has been updated to ${status}.`,
  };

  return sendNotification(
    "Customer",
    customerId,
    statusInfo.title,
    `${orderLabel}: ${statusInfo.message}`,
    {
      type: "Order",
      link: `/orders/${orderId}`,
      priority: status === "Cancelled" || status === "Rejected" ? "High" : "Medium",
    }
  );
};

/**
 * Send product approval notification
 */
export const sendProductApprovalNotification = async (
  sellerId: string,
  productId: string,
  status: "Approved" | "Rejected",
  rejectionReason?: string
) => {
  const title = status === "Approved" ? "Product Approved" : "Product Rejected";
  const message =
    status === "Approved"
      ? "Your product has been approved and is now live on the platform."
      : `Your product has been rejected. Reason: ${
          rejectionReason || "Not specified"
        }`;

  return sendNotification("Seller", sellerId, title, message, {
    type: status === "Approved" ? "Success" : "Error",
    link: `/products/${productId}`,
    priority: "Medium",
  });
};

/**
 * Tell all admins that a seller or delivery partner is waiting for approval.
 * Never throws, so a notification problem cannot break the registration.
 */
export const notifyAdminsOfApprovalRequest = async (
  applicantType: "Seller" | "Delivery",
  applicantName: string,
  isResubmission = false
) => {
  const label = applicantType === "Seller" ? "Seller" : "Delivery Partner";
  try {
    await sendBroadcastNotification(
      "Admin",
      isResubmission ? `${label} Resubmitted for Approval` : `New ${label} Registration`,
      `${label} "${applicantName}" has ${isResubmission ? "resubmitted their profile" : "registered"} and is pending approval.`,
      {
        type: "System",
        link: applicantType === "Seller" ? "/admin/manage-seller/list" : "/admin/delivery-boy/manage",
        priority: "High",
      }
    );
  } catch (err) {
    console.error(`Error notifying admins of ${label} approval request:`, err);
  }
};

/**
 * Tell the seller and all admins that a customer asked to return an item.
 * Never throws, so a notification problem cannot break the return request.
 */
export const notifyReturnRequest = async (order: any, orderItem: any, quantity: number, reason: string) => {
  const title = "New Return Request";
  const message = `Order #${getOrderNumber(order)}: customer wants to return ${orderItem.productName} (Qty: ${quantity}). Reason: ${reason}`;
  const options = { type: "Order", priority: "High" };
  const settings = await AppSettings.getSettings().catch(() => null);
  const pickupFee = settings?.returnPickupFee || 20;

  const results = await Promise.allSettled([
    sendNotification("Seller", String(orderItem.seller?._id || orderItem.seller), title, `${message}. When a rider brings it back, a ₹${pickupFee} return pickup fee is deducted from your wallet.`, {
      ...options,
      link: "/seller/return",
    }),
    sendBroadcastNotification("Admin", title, message, { ...options, link: "/admin/return" }),
  ]);
  results.forEach((result, i) => {
    if (result.status === "rejected") {
      console.error(`Error notifying ${i === 0 ? "seller" : "admins"} of return request:`, result.reason);
    }
  });
};

/**
 * Tell a delivery partner that the admin approved or rejected their account.
 * Only sends when the status really changed. Never throws, so a notification
 * problem cannot break the status update.
 */
export const notifyDeliveryAccountStatus = async (
  deliveryId: string,
  previousStatus: string | undefined,
  newStatus: string,
  rejectionReason?: string
) => {
  if (previousStatus === newStatus) return;
  try {
    if (newStatus === "Active") {
      await sendNotification(
        "Delivery",
        deliveryId,
        "Account Approved",
        "Your delivery partner account has been approved. You can now go online and start accepting orders.",
        { type: "Success", link: "/delivery", priority: "High" }
      );
    } else if (newStatus === "Rejected") {
      await sendNotification(
        "Delivery",
        deliveryId,
        "Account Rejected",
        rejectionReason || "Your application was rejected. Please check your documents and try again.",
        { type: "Error", link: "/delivery/profile", priority: "High" }
      );
    }
  } catch (err) {
    console.error(`Error notifying delivery partner ${deliveryId} of status change:`, err);
  }
};

/**
 * Tell a seller that the admin approved or rejected their account.
 * Only sends when the status really changed. Never throws, so a notification
 * problem cannot break the status update.
 */
export const notifySellerAccountStatus = async (
  sellerId: string,
  previousStatus: string | undefined,
  newStatus: string,
  rejectionReason?: string
) => {
  if (previousStatus === newStatus) return;
  try {
    if (newStatus === "Approved") {
      await sendNotification(
        "Seller",
        sellerId,
        "Store Approved",
        "Your store has been approved. Your products can now be seen by customers when your shop is open.",
        { type: "Success", link: "/seller", priority: "High" }
      );
    } else if (newStatus === "Payment Pending") {
      await sendNotification(
        "Seller",
        sellerId,
        "Store Approved - Payment Required",
        "Your store has been approved. Please pay for your subscription plan to activate it.",
        { type: "Payment", link: "/seller/subscription", priority: "High" }
      );
    } else if (newStatus === "Rejected") {
      await sendNotification(
        "Seller",
        sellerId,
        "Store Rejected",
        rejectionReason || "Your application was rejected. Please check your details and documents, then resubmit.",
        { type: "Error", link: "/seller", priority: "High" }
      );
    }
  } catch (err) {
    console.error(`Error notifying seller ${sellerId} of status change:`, err);
  }
};
