import { getOrderItemVariationName } from "./productStockService";
import { Server as SocketIOServer } from "socket.io";
import OrderItem from "../models/OrderItem";
import mongoose from "mongoose";
import Notification from "../models/Notification";
import { sendPushNotification } from "./firebaseAdmin";
import Seller from "../models/Seller";
import Order from "../models/Order";
import { SELLER_OFFER_WINDOW_MS } from "./orderOfferWindow";

type SellerOrderEvent =
  | "NEW_ORDER"
  | "STATUS_UPDATE"
  | "ORDER_CANCELLED"
  | "RIDER_ARRIVED"
  | "PARCEL_PICKED_UP";

const sellerMessage = (order: any, type: SellerOrderEvent) => {
  switch (type) {
    case "NEW_ORDER":
      return {
        title: "New Order Received",
        message: `You have received a new order #${order.orderNumber}`,
        priority: "High",
      };
    case "ORDER_CANCELLED":
      return {
        title: "Order Cancelled",
        message: `Order #${order.orderNumber} has been cancelled`,
        priority: "Urgent",
      };
    case "RIDER_ARRIVED":
      return {
        title: "Rider Arrived",
        message: `Your delivery rider has arrived. Please hand over the parcel. Open order #${order.orderNumber} for the pickup OTP.`,
        priority: "High",
      };
    case "PARCEL_PICKED_UP":
      return {
        title: "Parcel Picked Up",
        message: `Parcel successfully picked up by the rider. Order #${order.orderNumber}`,
        priority: "Medium",
      };
    default:
      return {
        title: "Order Status Updated",
        message: `Order #${order.orderNumber} status changed to ${order.status}`,
        priority: "Medium",
      };
  }
};

/**
 * Build the payload the seller app's popup shows
 */
function buildSellerNotificationData(
  order: any,
  sellerItems: any[],
  type: SellerOrderEvent,
) {
  const placedAt = order.createdAt ? new Date(order.createdAt) : new Date();
  const { title, message } = sellerMessage(order, type);
  return {
    type,
    title,
    message,
    orderId: order._id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customer: {
      name: order.customerName,
      email: order.customerEmail,
      phone: order.customerPhone,
      address: order.deliveryAddress,
    },
    items: sellerItems.map((item: any) => ({
      productName: item.productName,
      quantity: item.quantity,
      price: item.unitPrice,
      total: item.total,
      variation: getOrderItemVariationName(item),
    })),
    totalAmount: sellerItems.reduce(
      (acc: number, item: any) => acc + (item.total || 0),
      0,
    ),
    timestamp: new Date(),
    expiresAt:
      type === "NEW_ORDER"
        ? new Date(placedAt.getTime() + SELLER_OFFER_WINDOW_MS)
        : undefined,
  };
}

/**
 * New orders a seller has not accepted or rejected yet, still inside the
 * accept window. Lets the app show the popup to a seller who opens it after
 * the order arrived.
 */
export async function getPendingSellerOrderAlerts(sellerId: string) {
  const cutoff = new Date(Date.now() - SELLER_OFFER_WINDOW_MS);
  const sellerObjectId = new mongoose.Types.ObjectId(sellerId);

  const orderIds = await (OrderItem as mongoose.Model<any>).distinct("order", {
    seller: sellerObjectId,
    createdAt: { $gte: cutoff },
  });
  if (orderIds.length === 0) return [];

  const orders = await (Order as mongoose.Model<any>)
    .find({
      _id: { $in: orderIds },
      status: "Received",
      isParent: { $ne: true },
      createdAt: { $gte: cutoff },
    })
    .sort({ createdAt: 1 })
    .lean();
  if (orders.length === 0) return [];

  const items = await (OrderItem as mongoose.Model<any>)
    .find({ order: { $in: orders.map((o: any) => o._id) }, seller: sellerObjectId })
    .lean();

  return orders.map((order: any) =>
    buildSellerNotificationData(
      order,
      items.filter((i: any) => String(i.order) === String(order._id)),
      "NEW_ORDER",
    ),
  );
}

/**
 * Notify the sellers involved in an order about a new order or a change.
 * With onlySellerId, just that seller is told.
 */
export async function notifySellersOfOrderUpdate(
  io: SocketIOServer,
  order: any,
  type: SellerOrderEvent,
  onlySellerId?: string,
): Promise<void> {
  try {
    if (!io) {
      console.error(
        "Socket.io server not provided to notifySellersOfOrderUpdate",
      );
      return;
    }

    // Get all unique seller IDs from order items
    // If items are populated, we can get them directly, otherwise we need to query
    let orderItems = order.items || [];

    // If items are just IDs or if we want to be safe, fetch the full OrderItem details to get seller IDs
    // This is crucial because capturePayment might pass a non-populated order.
    if (
      orderItems.length > 0 &&
      (typeof orderItems[0] === "string" ||
        orderItems[0] instanceof mongoose.Types.ObjectId ||
        !orderItems[0].seller)
    ) {
      orderItems = await (OrderItem as mongoose.Model<any>)
        .find({ order: order._id })
        .populate("seller");
    }

    // Helper to get ID string regardless of whether it's populated or an ObjectId
    const getSellerId = (item: any) => {
      const seller = item.seller;
      if (!seller) return null;
      return (seller._id || seller).toString();
    };

    const sellerIdsSet = new Set<string>(
      orderItems.map(getSellerId).filter(Boolean) as string[],
    );
    const sellerIds = Array.from(sellerIdsSet).filter(
      (id) => !onlySellerId || id === String(onlySellerId),
    );

    console.log(
      `🔔 Notifying ${sellerIds.length} sellers about ${type} for order ${order.orderNumber}`,
    );
    console.log(`🔍 [DEBUG] Extracted sellerIds:`, sellerIds);

    // Fetch Seller details to get FCM tokens
    const sellers = await Seller.find({ _id: { $in: sellerIds } }).select('_id fcmTokens fcmTokenMobile');
    const sellerMap = new Map(sellers.map(s => [s._id.toString(), s]));

    // Debug: print all active seller rooms
    const activeRooms = Array.from(io.sockets.adapter.rooms.keys()).filter(
      (room) => room.startsWith("seller-"),
    );
    console.log(`🔍 [DEBUG] Active seller rooms right now:`, activeRooms);

    for (const sellerId of sellerIds) {
      const roomName = `seller-${sellerId}`;
      const room = io.sockets.adapter.rooms.get(roomName);

      // Get only items belonging to this seller
      const sellerSpecificItems = orderItems.filter(
        (item: any) => getSellerId(item) === sellerId,
      );

      const notificationData = buildSellerNotificationData(
        order,
        sellerSpecificItems,
        type,
      );

      // Save notification to database
      const { title, message, priority } = sellerMessage(order, type);

      try {
        await Notification.create({
          recipientType: "Seller",
          recipientId: sellerId,
          title,
          message,
          type: "Order",
          link: `/seller/orders/${order._id}`,
          actionLabel: "View Order",
          priority,
        });
      } catch (dbErr) {
        console.error(
          `Failed to save notification to DB for seller ${sellerId}:`,
          dbErr,
        );
      }

      // Emit to seller-specific room
      io.to(roomName).emit("seller-notification", notificationData);

      if (room && room.size > 0) {
        console.log(
          `✅ SUCCESS: Emitted notification to ${roomName} (${room.size} active connections)`,
        );
      } else {
        console.log(
          `⚠️ WARNING: Room ${roomName} is empty. Seller may not be connected or room name mismatch.`,
        );
      }

      // Send Push Notification (FCM)
      const seller = sellerMap.get(sellerId);
      if (seller) {
        const tokens = [
          ...(seller.fcmTokenMobile || []),
          ...(seller.fcmTokens || []),
        ];

        if (tokens.length > 0) {
          sendPushNotification(tokens, {
            title,
            body: message,
            data: {
              type: type === "NEW_ORDER" ? "new_order" : "order_update",
              orderId: order._id.toString(),
              orderNumber: order.orderNumber,
              link: `/seller/orders/${order._id}`,
              click_action: "FLUTTER_NOTIFICATION_CLICK",
            },
          }).catch(err => {
            console.error(`Failed to send FCM to seller ${sellerId}:`, err);
          });
          
          console.log(`📱 Sent FCM push notification to seller ${sellerId} (${tokens.length} tokens)`);
        }
      }
    }
  } catch (error) {
    console.error("Error in notifySellersOfOrderUpdate:", error);
  }
}
