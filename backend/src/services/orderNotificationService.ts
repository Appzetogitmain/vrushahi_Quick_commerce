import { getOrderItemVariationName } from "./productStockService";
import { Server as SocketIOServer } from "socket.io";
import Delivery from "../models/Delivery";
import Order from "../models/Order";
import DeliveryTracking from "../models/DeliveryTracking";
import mongoose from "mongoose";
import { notifySellersOfOrderUpdate } from "./sellerNotificationService";
import { removeDeadTokens } from "../utils/pushNotificationHelper";
import { sendPushNotification } from "./firebaseAdmin";
import { calculateDeliveryBoyEarning } from "./commissionService";
import AppSettings from "../models/AppSettings";
import { getOrderPickupPoints, isValidCoords } from "./pickupLocationService";
import { alertAdminsNoRider, NoRiderReason, NO_RIDER } from "./noRiderAlertService";
import { getRiderSearchSettings } from "./radiusSettingsService";
import { ensureRoadDistance } from "./mapService";

// A rider may drift slightly outside the priority radius before accepting. The
// maximum search radius has no leeway.
const ACCEPT_DISTANCE_SLACK_KM = 2;

// Ignore offers older than this (e.g. after the server was down)
const MAX_OFFER_AGE_MS = 2 * 60 * 60 * 1000;

/** Orders whose current rider offer started in this period */
const offerStartedBetween = (from: Date, to: Date) => ({
  $or: [
    { riderOfferStartedAt: { $gte: from, $lte: to } },
    { riderOfferStartedAt: { $exists: false }, sellerAcceptedAt: { $gte: from, $lte: to } },
  ],
});

// Track order notification state
export interface OrderNotificationState {
  orderId: string;
  notifiedDeliveryBoys: Set<string>;
  rejectedDeliveryBoys: Set<string>;
  acceptedBy: string | null;
}

export const notificationStates = new Map<string, OrderNotificationState>();

/**
 * Calculate distance between two coordinates using Haversine formula
 * Returns distance in kilometers
 */
function calculateDistance(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371; // Earth's radius in kilometers
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Last known coordinates of each rider: their live location, or for riders who
 * never reported one, their latest order tracking. Riders with no known
 * location are left out.
 */
async function getRiderCoords(
  riders: any[],
): Promise<Map<string, { lat: number; lng: number }>> {
  const result = new Map<string, { lat: number; lng: number }>();
  const withoutLive: any[] = [];
  for (const rider of riders) {
    const [lng, lat] = rider.location?.coordinates || [];
    if (isValidCoords(lat, lng)) result.set(String(rider._id), { lat, lng });
    else withoutLive.push(rider._id);
  }
  if (withoutLive.length === 0) return result;

  const records = await DeliveryTracking.aggregate([
    { $match: { deliveryBoy: { $in: withoutLive } } },
    { $sort: { "currentLocation.timestamp": -1, updatedAt: -1 } },
    {
      $group: {
        _id: "$deliveryBoy",
        current: { $first: "$currentLocation" },
        legacyLat: { $first: "$latitude" },
        legacyLng: { $first: "$longitude" },
      },
    },
  ]);
  for (const record of records) {
    const lat = record.current?.latitude ?? record.legacyLat;
    const lng = record.current?.longitude ?? record.legacyLng;
    if (isValidCoords(lat, lng)) result.set(String(record._id), { lat, lng });
  }
  return result;
}

/**
 * Find delivery boys near a specific location within a radius
 * Uses the delivery boy's location from the Delivery model (preferred)
 * or falls back to DeliveryTracking
 */
export async function findDeliveryBoysNearLocation(
  latitude: number,
  longitude: number,
  radiusKm: number = 10,
): Promise<{ deliveryBoyId: mongoose.Types.ObjectId; distance: number }[]> {
  try {
    // 1. Try to find delivery boys using the new GeoJSON location field in Delivery model
    const nearbyDeliveryBoys: {
      deliveryBoyId: mongoose.Types.ObjectId;
      distance: number;
    }[] = [];

    const now = new Date();
    try {
      const deliveryBoysWithLocation = await Delivery.find({
        isOnline: true,
        status: "Active",
        paymentStatus: { $ne: "Blocked" },
        $or: [
          { policeVerificationForm: { $exists: true, $ne: "" } },
          { policeVerificationDeadline: { $gt: now } },
          { policeVerificationDeadline: { $exists: false } },
        ],
        location: {
          $near: {
            $geometry: {
              type: "Point",
              coordinates: [longitude, latitude],
            },
            $maxDistance: radiusKm * 1000, // Convert km to meters
          },
        },
      }).select("_id location");

      if (deliveryBoysWithLocation.length > 0) {
        for (const db of deliveryBoysWithLocation) {
          if (db.location && db.location.coordinates) {
            const [dbLng, dbLat] = db.location.coordinates;
            const distance = calculateDistance(
              latitude,
              longitude,
              dbLat,
              dbLng,
            );
            nearbyDeliveryBoys.push({
              deliveryBoyId: db._id as mongoose.Types.ObjectId,
              distance,
            });
          }
        }

        console.log(
          `📍 Found ${nearbyDeliveryBoys.length} delivery boys using live location within ${radiusKm}km of seller`,
        );
        return nearbyDeliveryBoys.sort((a, b) => a.distance - b.distance);
      }
    } catch (nearErr: any) {
      console.log(
        `⚠️ GeoJSON $near query failed (${nearErr.message || nearErr.codeName}). Falling back to manual distance calculation...`,
      );
    }

    console.log(
      `⚠️ No delivery boys found within ${radiusKm}km using live location. Checking fallback...`,
    );

    // 2. Fallback: work the distance out here. Also covers riders who have no
    // live location but do have order tracking. Riders whose location is
    // unknown are never treated as nearby.
    const onlineRiders = await Delivery.find({
      isOnline: true,
      status: "Active",
      paymentStatus: { $ne: "Blocked" },
      $or: [
        { policeVerificationForm: { $exists: true, $ne: "" } },
        { policeVerificationDeadline: { $gt: now } },
        { policeVerificationDeadline: { $exists: false } },
      ],
    }).select("_id location");

    const coordsByRider = await getRiderCoords(onlineRiders);
    for (const [riderId, coords] of Array.from(coordsByRider.entries())) {
      const distance = calculateDistance(latitude, longitude, coords.lat, coords.lng);
      if (distance <= radiusKm) {
        nearbyDeliveryBoys.push({
          deliveryBoyId: new mongoose.Types.ObjectId(riderId),
          distance,
        });
      }
    }

    // Sort by distance (nearest first)
    nearbyDeliveryBoys.sort((a, b) => a.distance - b.distance);

    console.log(
      `📍 Found ${nearbyDeliveryBoys.length} delivery boys (fallback) within ${radiusKm}km`,
    );
    return nearbyDeliveryBoys;
  } catch (error) {
    console.error("Error finding nearby delivery boys:", error);
    return [];
  }
}

/**
 * Find riders within a distance of an order's pickup points, nearest
 * first. Returns an empty list when nobody is near: far-away riders are never
 * offered the order.
 */
export async function findDeliveryBoysNearSellerLocations(
  order: any,
  radiusKm: number,
): Promise<mongoose.Types.ObjectId[]> {
  try {
    const points = await getOrderPickupPoints(order);
    if (points.length === 0) {
      console.warn(`⚠️ Order ${order.orderNumber || order._id} has no pickup location`);
      return [];
    }

    const nearest = new Map<string, number>();
    for (const point of points) {
      const riders = await findDeliveryBoysNearLocation(
        point.latitude,
        point.longitude,
        radiusKm,
      );
      for (const rider of riders) {
        const id = rider.deliveryBoyId.toString();
        nearest.set(id, Math.min(nearest.get(id) ?? Infinity, rider.distance));
      }
    }

    return Array.from(nearest.entries())
      .sort((a, b) => a[1] - b[1])
      .map(([id]) => new mongoose.Types.ObjectId(id));
  } catch (error) {
    console.error("Error finding delivery boys near seller locations:", error);
    return [];
  }
}

/**
 * Active riders within a distance of an order's store (the nearest one, if it
 * has several), for the admin to choose from. Online riders first, then nearest.
 * Offline riders are placed by their last known location.
 */
export async function getRidersNearOrder(order: any, radiusKm: number) {
  const points = await getOrderPickupPoints(order);
  if (points.length === 0) return { hasStoreLocation: false, riders: [] };

  const riders: any[] = await (Delivery as mongoose.Model<any>)
    .find({ status: "Active" })
    .select("name mobile city available isOnline location")
    .lean();
  const coordsByRider = await getRiderCoords(riders);

  const nearby = riders
    .map((rider) => {
      const coords = coordsByRider.get(String(rider._id));
      const distanceKm = coords
        ? Math.min(
            ...points.map((p) => calculateDistance(p.latitude, p.longitude, coords.lat, coords.lng)),
          )
        : Infinity;
      return {
        _id: String(rider._id),
        name: rider.name as string,
        mobile: rider.mobile as string,
        city: rider.city as string | undefined,
        isOnline: !!rider.isOnline,
        distanceKm,
      };
    })
    .filter((rider) => rider.distanceKm <= radiusKm)
    .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || a.distanceKm - b.distanceKm);
  return { hasStoreLocation: true, riders: nearby };
}

/** Whether a rider is close enough to one of the order's pickup points */
export async function isRiderNearPickup(order: any, riderId: string, radiusKm: number): Promise<boolean> {
  const rider = await Delivery.findById(riderId).select("_id location");
  if (!rider) return false;
  const coords = (await getRiderCoords([rider])).get(String(rider._id));
  if (!coords) return false;
  const points = await getOrderPickupPoints(order);
  return points.some(
    (p) =>
      calculateDistance(p.latitude, p.longitude, coords.lat, coords.lng) <= radiusKm,
  );
}

/** Close the Accept/Reject popup for an order in every rider's app */
export function withdrawRiderOffer(io: SocketIOServer, orderId: string, acceptedBy = ""): void {
  const rooms = new Set<string>();
  for (const id of Array.from(notificationStates.get(orderId)?.notifiedDeliveryBoys || [])) {
    rooms.add(`delivery-${String(id).trim()}`);
  }
  for (const room of Array.from(io.sockets.adapter.rooms.keys())) {
    if (/^delivery-[a-f0-9]{24}$/i.test(room)) rooms.add(room);
  }
  if (acceptedBy) rooms.add(`delivery-${acceptedBy}`);
  for (const room of Array.from(rooms)) {
    io.to(room).emit("order-accepted", { orderId, acceptedBy });
  }
  notificationStates.delete(orderId);
}

/**
 * When the rider offer for an order expires
 */
function riderOfferExpiresAt(order: any, acceptWindowMs: number): Date {
  const start = order.riderOfferStartedAt || order.sellerAcceptedAt || order.updatedAt || order.createdAt || new Date();
  return new Date(new Date(start).getTime() + acceptWindowMs);
}

/**
 * Build the payload the rider app's Accept/Reject popup shows
 */
function buildRiderOrderData(order: any, acceptWindowMs: number) {
  return {
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: {
      address: order.deliveryAddress?.address,
      city: order.deliveryAddress?.city,
      state: order.deliveryAddress?.state,
      pincode: order.deliveryAddress?.pincode,
    },
    items: (order.items || []).map((item: any) => ({
      productName: item.productName,
      quantity: item.quantity,
      variation: getOrderItemVariationName(item),
    })),
    total: order.total,
    subtotal: order.subtotal,
    shipping: order.shipping,
    createdAt: order.createdAt,
    expiresAt: riderOfferExpiresAt(order, acceptWindowMs),
  };
}

/**
 * Orders this rider can still accept: the seller accepted them inside the
 * offer window, no rider has taken them, and this rider has not declined.
 * Lets the app show the popup to a rider who opens it after the order was
 * sent out (or who missed the live notification).
 */
export async function getAvailableOrdersForRider(riderId: string) {
  const now = new Date();
  const riderObjectId = new mongoose.Types.ObjectId(riderId);

  // Same eligibility rules as the live notification
  const rider = await Delivery.findOne({
    _id: riderObjectId,
    isOnline: true,
    status: "Active",
    paymentStatus: { $ne: "Blocked" },
    $or: [
      { policeVerificationForm: { $exists: true, $ne: "" } },
      { policeVerificationDeadline: { $gt: now } },
      { policeVerificationDeadline: { $exists: false } },
    ],
  }).select("_id");
  if (!rider) return [];

  // Skip riders already at their limit of active orders
  const appSettings = await AppSettings.findOne();
  const maxConcurrentOrders = appSettings?.riderMaxConcurrentOrders || 1;
  const activeCount = await Order.countDocuments({
    deliveryBoy: riderObjectId,
    deliveryBoyStatus: { $in: ["Assigned", "Picked Up", "In Transit"] },
    status: { $nin: ["Delivered", "Cancelled", "Rejected", "Returned"] },
  });
  if (activeCount >= maxConcurrentOrders) return [];

  const { priorityKm, maxKm, acceptWindowMs } = await getRiderSearchSettings();
  const cutoff = new Date(now.getTime() - acceptWindowMs);
  const candidates = await (Order as mongoose.Model<any>)
    .find({
      status: "Accepted",
      isParent: { $ne: true },
      $and: [NO_RIDER, offerStartedBetween(cutoff, now)],
      rejectedByDeliveryBoys: { $ne: riderObjectId },
    })
    .populate({ path: "items", populate: { path: "seller" } })
    .sort({ createdAt: 1 })
    .limit(20)
    .lean();

  const available: any[] = [];
  for (const order of candidates) {
    // Same distance rule as the live offer for the order's current wave
    const radiusKm = order.riderOfferWave === 2 ? maxKm : priorityKm;
    if (!(await isRiderNearPickup(order, riderId, radiusKm))) continue;

    // Let this rider accept/reject even though they joined after the broadcast
    const state = notificationStates.get(order._id.toString());
    if (state) state.notifiedDeliveryBoys.add(riderId);

    const earningInfo = await calculateDeliveryBoyEarning(order);
    available.push({
      ...buildRiderOrderData(order, acceptWindowMs),
      expectedEarning: earningInfo.amount,
    });
  }
  return available;
}

/**
 * Offer a newly accepted order to riders. Those within the priority radius get
 * it first; the search extends to the maximum radius when none of them is
 * available, all decline, or time runs out.
 */
export async function notifyDeliveryBoysOfNewOrder(
  io: SocketIOServer,
  order: any,
): Promise<void> {
  const orderId = order._id.toString();
  try {
    const populatedOrder = await (Order as mongoose.Model<any>)
      .findByIdAndUpdate(
        orderId,
        { $set: { riderOfferWave: 1, riderOfferStartedAt: new Date() } },
        { new: true },
      )
      .populate({ path: "items", populate: { path: "seller" } })
      .lean();
    if (!populatedOrder) return;

    const { priorityKm } = await getRiderSearchSettings();
    const result = await offerOrderToRiders(io, populatedOrder, priorityKm);
    if (result !== "offered") await expandRiderSearch(io, orderId, result);
  } catch (error) {
    console.error(`Error offering order ${orderId} to riders:`, error);
  }
}

/**
 * Extend an order's search to the maximum radius. Admins are alerted when that
 * finds no further rider. Returns false when it was already extended, or the
 * order no longer needs a rider.
 */
async function expandRiderSearch(
  io: SocketIOServer,
  orderId: string,
  reason: NoRiderReason,
): Promise<boolean> {
  // Claimed atomically, so a wave is never sent twice
  const order: any = await (Order as mongoose.Model<any>)
    .findOneAndUpdate(
      { _id: orderId, status: "Accepted", riderOfferWave: 1, ...NO_RIDER },
      { $set: { riderOfferWave: 2, riderOfferStartedAt: new Date() } },
      { new: true },
    )
    .populate({ path: "items", populate: { path: "seller" } })
    .lean();
  if (!order) return false;

  const { maxKm } = await getRiderSearchSettings();
  const result = await offerOrderToRiders(io, order, maxKm);
  if (result !== "offered") {
    // Say what happened to the first riders, if there were any
    await alertAdminsNoRider(orderId, reason === "none_nearby" ? result : reason);
  }
  return true;
}

/**
 * Move on orders nobody accepted in time: extend the search after the first
 * wave, alert admins after the second. Run on a timer.
 */
export async function processExpiredRiderOffers(io: SocketIOServer): Promise<void> {
  const now = Date.now();
  const { acceptWindowMs } = await getRiderSearchSettings();
  const orders = await (Order as mongoose.Model<any>)
    .find({
      status: "Accepted",
      isParent: { $ne: true },
      noRiderAlertAt: { $exists: false },
      $and: [
        NO_RIDER,
        offerStartedBetween(new Date(now - MAX_OFFER_AGE_MS), new Date(now - acceptWindowMs)),
      ],
    })
    .select("_id riderOfferWave")
    .lean();
  for (const order of orders as any[]) {
    const orderId = String(order._id);
    if (order.riderOfferWave === 1) await expandRiderSearch(io, orderId, "not_accepted");
    else await alertAdminsNoRider(orderId, "not_accepted");
  }
}

/**
 * Send an order to every available rider within a distance of the store who
 * hasn't been offered it yet
 */
async function offerOrderToRiders(
  io: SocketIOServer,
  order: any,
  radiusKm: number,
): Promise<"offered" | "none_nearby" | "all_busy"> {
  const alreadyAsked = new Set<string>([
    ...Array.from(notificationStates.get(order._id.toString())?.notifiedDeliveryBoys || []),
    ...(order.rejectedByDeliveryBoys || []).map(String),
  ]);
  let nearbyDeliveryBoyIds = (await findDeliveryBoysNearSellerLocations(order, radiusKm)).filter(
    (id) => !alreadyAsked.has(id.toString()),
  );
  if (nearbyDeliveryBoyIds.length === 0) return "none_nearby";

  // --- FILTER BUSY DELIVERY BOYS ---
  // Get max concurrent orders limit from AppSettings
  const appSettings = await AppSettings.findOne();
  const maxConcurrentOrders = appSettings?.riderMaxConcurrentOrders || 1;

  // Find which delivery boys have reached or exceeded maxConcurrentOrders
  const busyAgg = await Order.aggregate([
    {
      $match: {
        deliveryBoy: { $in: nearbyDeliveryBoyIds },
        deliveryBoyStatus: { $in: ["Assigned", "Picked Up", "In Transit"] },
        status: { $nin: ["Delivered", "Cancelled", "Rejected", "Returned"] },
      },
    },
    {
      $group: {
        _id: "$deliveryBoy",
        activeCount: { $sum: 1 },
      },
    },
    {
      $match: {
        activeCount: { $gte: maxConcurrentOrders },
      },
    },
  ]);

  if (busyAgg.length > 0) {
    const busyIdsSet = new Set(busyAgg.map((b) => b._id.toString()));

    const originalCount = nearbyDeliveryBoyIds.length;
    nearbyDeliveryBoyIds = nearbyDeliveryBoyIds.filter(
      (id) => !busyIdsSet.has(id.toString()),
    );

    console.log(
      `ℹ️ Filtered out ${originalCount - nearbyDeliveryBoyIds.length} busy delivery boys (>= ${maxConcurrentOrders} orders). Active: ${nearbyDeliveryBoyIds.length}`,
    );

    if (nearbyDeliveryBoyIds.length === 0) {
      return "all_busy";
    }
  }
  // ---------------------------------

  // Prepare order data for notification
  await ensureRoadDistance(order);
  const { acceptWindowMs } = await getRiderSearchSettings();
  const orderData = buildRiderOrderData(order, acceptWindowMs);

  // Fetch delivery boy documents to get FCM tokens
  const deliveryBoys = await Delivery.find({
    _id: { $in: nearbyDeliveryBoyIds },
  }).select("_id fcmTokens fcmTokenMobile name");

  const deliveryBoyMap = new Map(
    deliveryBoys.map((db) => [db._id.toString(), db]),
  );

  const orderId = order._id.toString();
  const riderIds = nearbyDeliveryBoyIds.map((id) => id.toString().trim());

  // Record who is being offered the order BEFORE sending anything, so a
  // rider who taps Accept immediately is already allowed to.
  const existingState = notificationStates.get(orderId);
  if (existingState) {
    riderIds.forEach((id) => existingState.notifiedDeliveryBoys.add(id));
  } else {
    notificationStates.set(orderId, {
      orderId,
      notifiedDeliveryBoys: new Set(riderIds),
      rejectedDeliveryBoys: new Set(),
      acceptedBy: null,
    });
  }

  // Earning depends on the order, not the rider: work it out once
  const earningInfo = await calculateDeliveryBoyEarning(order);
  const personalizedOrderData = {
    ...orderData,
    expectedEarning: earningInfo.amount,
  };

  let socketCount = 0;
  let pushCount = 0;

  // Notify EVERY eligible nearby rider on both channels:
  // - socket: instant popup if the app is open
  // - push: sound + system notification even if the app is in the
  //   background or closed (a "connected" socket doesn't mean the rider
  //   is looking at the app, so push is always sent too)
  for (const idString of riderIds) {
    const roomName = `delivery-${idString}`;
    const room = io.sockets.adapter.rooms.get(roomName);
    if (room && room.size > 0) {
      io.to(roomName).emit("new-order", personalizedOrderData);
      socketCount++;
    }

    const deliveryBoy = deliveryBoyMap.get(idString);
    const tokens = deliveryBoy
      ? [...(deliveryBoy.fcmTokenMobile || []), ...(deliveryBoy.fcmTokens || [])]
      : [];
    if (tokens.length > 0) {
      pushCount++;
      sendPushNotification(tokens, {
        title: "New Order Available! 📦",
        body: `Order #${order.orderNumber} is available. You will earn ₹${earningInfo.amount}. Accept fast!`,
        data: {
          type: "new_order",
          orderId: orderId,
          orderNumber: String(order.orderNumber),
          expectedEarning: String(earningInfo.amount),
          // Opens the rider app, which loads the Accept/Reject popup
          link: "/delivery",
          click_action: "FLUTTER_NOTIFICATION_CLICK",
        },
      })
        .then((response: any) =>
          removeDeadTokens("Delivery", idString, tokens, response),
        )
        .catch((err) =>
          console.error(`Failed to send FCM to delivery boy ${idString}:`, err),
        );
    } else {
      console.log(
        `ℹ️ Rider ${deliveryBoy?.name || idString} has no push token; they will see the order when the app is open.`,
      );
    }
  }

  console.log(
    `📢 Offered order ${order.orderNumber} to ${riderIds.length} riders within ${radiusKm}km (socket: ${socketCount}, push: ${pushCount})`,
  );
  return "offered";
}

/**
 * Handle order acceptance by a delivery boy
 */
export async function handleOrderAcceptance(
  io: SocketIOServer,
  orderId: string,
  deliveryBoyId: string,
): Promise<{ success: boolean; message: string }> {
  try {
    const state = notificationStates.get(orderId);
    const normalizedDeliveryBoyId = String(deliveryBoyId).trim();

    const offered: any = await (Order as mongoose.Model<any>)
      .findById(orderId)
      .select("pickupLocations riderOfferWave")
      .lean();
    const { priorityKm, maxKm } = await getRiderSearchSettings();
    const allowedKm =
      offered?.riderOfferWave === 1 ? Math.min(priorityKm + ACCEPT_DISTANCE_SLACK_KM, maxKm) : maxKm;
    if (offered && !(await isRiderNearPickup(offered, normalizedDeliveryBoyId, allowedKm))) {
      return {
        success: false,
        message: "You are too far from the store to take this order",
      };
    }

    // 1. In-Memory Check (Preferred)
    if (state) {
      // Check if already accepted in memory
      if (state.acceptedBy) {
        return {
          success: false,
          message: "Order already accepted by another delivery boy",
        };
      }

      // Check if this delivery boy was notified
      if (!state.notifiedDeliveryBoys.has(normalizedDeliveryBoyId)) {
        console.warn(
          `⚠️ Delivery boy ${normalizedDeliveryBoyId} not in notified list for acceptance of order ${orderId}. Notified:`,
          Array.from(state.notifiedDeliveryBoys),
        );
        return {
          success: false,
          message: "You were not notified about this order",
        };
      }

      // Check if this delivery boy already rejected
      if (state.rejectedDeliveryBoys.has(normalizedDeliveryBoyId)) {
        return {
          success: false,
          message: "You have already rejected this order",
        };
      }

      // Mark as accepted in memory
      state.acceptedBy = normalizedDeliveryBoyId;
    } else {
      console.log(
        `⚠️ Notification state missing for order ${orderId}. Checking database for fallback...`,
      );
      // 2. Database Fallback (For server restarts/stale notifications)
      // We skip "notified" and "rejected" checks because that data is lost.
      // We assume if they have the ID, they were notified effectively.
    }

    const riderObjectId = new mongoose.Types.ObjectId(normalizedDeliveryBoyId);

    // Assign atomically: only succeeds if no other rider got there first, the
    // order is still waiting for a rider, and this rider has not declined it.
    const order = await (Order as mongoose.Model<any>).findOneAndUpdate(
      {
        _id: orderId,
        status: "Accepted",
        $or: [{ deliveryBoy: { $exists: false } }, { deliveryBoy: null }],
        rejectedByDeliveryBoys: { $ne: riderObjectId },
      },
      {
        $set: {
          deliveryBoy: riderObjectId,
          deliveryBoyStatus: "Assigned",
          assignedAt: new Date(),
          status: "Processed", // Mark as processed when assigned
        },
      },
      { new: true },
    );

    if (!order) {
      if (state && state.acceptedBy === normalizedDeliveryBoyId) {
        state.acceptedBy = null; // let others still try
      }
      const existing: any = await (Order as mongoose.Model<any>)
        .findById(orderId)
        .select("deliveryBoy status rejectedByDeliveryBoys")
        .lean();
      if (!existing) {
        return { success: false, message: "Order not found" };
      }
      if (existing.deliveryBoy) {
        return {
          success: false,
          message: "Order already assigned to another delivery boy",
        };
      }
      if (
        (existing.rejectedByDeliveryBoys || []).some(
          (id: any) => String(id) === normalizedDeliveryBoyId,
        )
      ) {
        return { success: false, message: "You have already rejected this order" };
      }
      return {
        success: false,
        message: `Order is no longer available (status: ${existing.status})`,
      };
    }

    // Remove the popup from every other rider's app right away
    withdrawRiderOffer(io, orderId, normalizedDeliveryBoyId);

    // Emit delivery-boy-accepted event to customer for tracking
    io.to(`order-${orderId}`).emit("delivery-boy-accepted", {
      orderId,
      deliveryBoyId: normalizedDeliveryBoyId,
      message: "Delivery boy accepted your order. Tracking started.",
    });

    // Notify sellers involved in this order that a rider has been assigned
    try {
      const fullOrderWithItems = await (Order as mongoose.Model<any>)
        .findById(orderId)
        .populate({
          path: "items",
          populate: { path: "seller" },
        })
        .lean();
      if (fullOrderWithItems) {
        await notifySellersOfOrderUpdate(
          io,
          fullOrderWithItems,
          "STATUS_UPDATE",
        );
        console.log(
          `📢 Notified sellers about rider assignment for order ${orderId}`,
        );
      }
    } catch (sellerNotifyError) {
      console.error(
        "Error notifying sellers about rider assignment:",
        sellerNotifyError,
      );
    }

    console.log(
      `✅ Order ${orderId} accepted by delivery boy ${normalizedDeliveryBoyId} ${state ? "(Memory)" : "(DB Fallback)"}`,
    );
    return { success: true, message: "Order accepted successfully" };
  } catch (error) {
    console.error("Error handling order acceptance:", error);
    return { success: false, message: "Error accepting order" };
  }
}

/**
 * Handle order rejection by a delivery boy
 */
export async function handleOrderRejection(
  io: SocketIOServer,
  orderId: string,
  deliveryBoyId: string,
): Promise<{ success: boolean; message: string; allRejected: boolean }> {
  try {
    const state = notificationStates.get(orderId);

    // Remember the decline on the order itself, so the order is not offered
    // to this rider again (survives app restarts and server restarts).
    try {
      await (Order as mongoose.Model<any>).updateOne(
        { _id: orderId },
        {
          $addToSet: {
            rejectedByDeliveryBoys: new mongoose.Types.ObjectId(
              String(deliveryBoyId).trim(),
            ),
          },
        },
      );
    } catch (persistErr) {
      console.error(`Failed to save rider rejection for order ${orderId}:`, persistErr);
    }

    if (!state) {
      // In-memory state was lost (PM2 restart / server redeploy).
      // Allow the delivery boy to dismiss the stale popup gracefully.
      console.warn(
        `⚠️ No notification state for order ${orderId} (likely PM2 restart). Allowing graceful dismiss.`,
      );
      return {
        success: true,
        message: "Order notification cleared",
        allRejected: false,
      };
    }

    // Check if already accepted
    if (state.acceptedBy) {
      return {
        success: false,
        message: "Order already accepted",
        allRejected: false,
      };
    }

    // Check if this delivery boy was notified
    const normalizedDeliveryBoyId = String(deliveryBoyId).trim();
    if (!state.notifiedDeliveryBoys.has(normalizedDeliveryBoyId)) {
      console.warn(
        `⚠️ Delivery boy ${normalizedDeliveryBoyId} not in notified list for order ${orderId}. Notified:`,
        Array.from(state.notifiedDeliveryBoys),
      );
      return {
        success: false,
        message: "You were not notified about this order",
        allRejected: false,
      };
    }

    // Check if already rejected
    if (state.rejectedDeliveryBoys.has(normalizedDeliveryBoyId)) {
      return {
        success: true,
        message: "You have already rejected this order",
        allRejected: false,
      };
    }

    // Mark as rejected
    state.rejectedDeliveryBoys.add(normalizedDeliveryBoyId);

    // Check if all delivery boys have rejected
    const allRejected =
      state.rejectedDeliveryBoys.size === state.notifiedDeliveryBoys.size;

    if (allRejected) {
      // Ask riders further away, or let an admin assign one or cancel. The
      // order stays open either way.
      if (!(await expandRiderSearch(io, orderId, "all_declined"))) {
        await alertAdminsNoRider(orderId, "all_declined");
        notificationStates.delete(orderId);
      }
    } else {
      // Emit rejection acknowledgment to the specific delivery boy
      io.to(`delivery-${deliveryBoyId}`).emit("order-rejection-acknowledged", {
        orderId,
      });
    }

    console.log(`🚫 Delivery boy ${deliveryBoyId} rejected order ${orderId}`);
    return { success: true, message: "Order rejected", allRejected };
  } catch (error) {
    console.error("Error handling order rejection:", error);
    return {
      success: false,
      message: "Error rejecting order",
      allRejected: false,
    };
  }
}

/**
 * Get notification state for an order
 */
export function getNotificationState(
  orderId: string,
): OrderNotificationState | undefined {
  return notificationStates.get(orderId);
}

/**
 * Clean up notification state (for testing or manual cleanup)
 */
export function clearNotificationState(orderId: string): void {
  notificationStates.delete(orderId);
}
