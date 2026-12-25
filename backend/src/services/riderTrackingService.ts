import mongoose from "mongoose";
import { Server as SocketIOServer } from "socket.io";
import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import Delivery from "../models/Delivery";
import DeliveryTracking from "../models/DeliveryTracking";
import { calculateDistance } from "../utils/locationHelper";
import { getOrderPickupPoints, isValidCoords, PickupPoint } from "./pickupLocationService";
import { generateSellerPickupOtp } from "./deliveryOtpService";
import { notifySellersOfOrderUpdate } from "./sellerNotificationService";

/** The rider counts as arrived at the store within this distance */
const ARRIVAL_RADIUS_KM = 0.1;
const NEAR_CUSTOMER_METERS = 100;
const AVERAGE_SPEED_METERS_PER_MIN = 500; // 30 km/h
const LOCATION_SAVE_INTERVAL_MS = 30 * 1000;
const FINISHED_STATUSES = ["Delivered", "Cancelled", "Rejected", "Returned"];
const RIDER_ACTIVE_STATUSES = ["Processed", "Shipped", "Out for Delivery"];

const orders = Order as mongoose.Model<any>;
const trackings = DeliveryTracking as mongoose.Model<any>;

// Last time each order's rider location was written to the database
const lastSavedAt = new Map<string, number>();

export const clearOrderTracking = (orderId: string) => {
  lastSavedAt.delete(String(orderId));
};

const findPickup = (order: any, sellerId: string) =>
  (order.sellerPickups || []).find((p: any) => String(p.seller) === String(sellerId));

const distanceAndEta = (lat: number, lng: number, toLat: any, toLng: any) => {
  if (!isValidCoords(toLat, toLng)) return { distance: null, eta: null };
  const distance = calculateDistance(lat, lng, toLat, toLng) * 1000;
  return { distance, eta: Math.ceil(distance / AVERAGE_SPEED_METERS_PER_MIN) };
};

const formatMinutes = (mins: number) => {
  if (mins < 60) return `${mins} min${mins === 1 ? "" : "s"}`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

/**
 * Time left until each running order reaches the customer, by order id: from the
 * rider's last known location, through the stores not picked up yet (nearest
 * first). Finished orders and addresses without a map location are left out.
 */
export async function getOrderEtas(orderList: any[], riderId: string): Promise<Map<string, string>> {
  const etas = new Map<string, string>();
  const active = orderList.filter(
    (o) =>
      !FINISHED_STATUSES.includes(o.status) &&
      isValidCoords(o.deliveryAddress?.latitude, o.deliveryAddress?.longitude),
  );
  if (active.length === 0) return etas;

  const rider: any = await (Delivery as mongoose.Model<any>).findById(riderId).select("location").lean();
  const [riderLng, riderLat] = rider?.location?.coordinates || [];

  await Promise.all(
    active.map(async (order) => {
      const stops =
        order.status === "Out for Delivery"
          ? []
          : (await getOrderPickupPoints(order)).filter((p) => !findPickup(order, p.sellerId)?.pickedUpAt);

      let position = isValidCoords(riderLat, riderLng) ? { latitude: riderLat, longitude: riderLng } : null;
      // Rider location never reported: count from the store
      if (!position) position = stops.shift() || null;
      if (!position) return;

      let km = 0;
      const goTo = (stop: { latitude: number; longitude: number }) => {
        km += calculateDistance(position!.latitude, position!.longitude, stop.latitude, stop.longitude);
        position = stop;
      };
      while (stops.length > 0) {
        const from = position;
        const distanceTo = (p: PickupPoint) =>
          calculateDistance(from.latitude, from.longitude, p.latitude, p.longitude);
        stops.sort((a, b) => distanceTo(a) - distanceTo(b));
        goTo(stops.shift()!);
      }
      goTo(order.deliveryAddress);

      const minutes = Math.max(1, Math.ceil((km * 1000) / AVERAGE_SPEED_METERS_PER_MIN));
      etas.set(String(order._id), formatMinutes(minutes));
    }),
  );
  return etas;
}

/** Customers follow their own orders, sellers orders with their items, admins all */
export async function canTrackOrder(
  orderId: string,
  user?: { userId: string; userType?: string },
): Promise<boolean> {
  if (!user?.userId || !mongoose.isValidObjectId(orderId)) return false;
  if (user.userType === "Admin") return true;
  if (user.userType === "Seller") {
    return !!(await (OrderItem as mongoose.Model<any>).exists({ order: orderId, seller: user.userId }));
  }
  return !!(await orders.exists({ _id: orderId, customer: user.userId }));
}

/** Where the assigned rider was last seen, or null once the order is finished */
export async function getLastRiderLocation(orderId: string) {
  const order: any = await orders.findById(orderId).select("deliveryBoy status").lean();
  if (!order?.deliveryBoy || FINISHED_STATUSES.includes(order.status)) return null;
  const tracking: any = await trackings
    .findOne({ order: orderId, deliveryBoy: order.deliveryBoy })
    .sort({ updatedAt: -1 })
    .select("currentLocation")
    .lean();
  const location = tracking?.currentLocation;
  return location && isValidCoords(location.latitude, location.longitude) ? location : null;
}

/** Records the first arrival at a store. True only for the call that records it. */
async function claimArrival(orderId: string, sellerId: string, riderId: string) {
  const seller = new mongoose.Types.ObjectId(sellerId);
  await orders.updateOne(
    { _id: orderId, deliveryBoy: riderId, "sellerPickups.seller": { $ne: seller } },
    { $push: { sellerPickups: { seller } } },
  );
  const result = await orders.updateOne(
    {
      _id: orderId,
      deliveryBoy: riderId,
      sellerPickups: { $elemMatch: { seller, arrivedAt: null, pickedUpAt: null } },
    },
    { $set: { "sellerPickups.$.arrivedAt": new Date() } },
  );
  return result.modifiedCount === 1;
}

/**
 * The rider is at the store: record the arrival, create the pickup OTP and tell
 * the seller. Used when GPS detects the arrival and when the rider asks for the
 * OTP by hand. The seller gets the arrival notification only once, and with
 * detectedByGps nothing happens unless this is the first arrival.
 */
export async function requestPickupOtp(
  io: SocketIOServer,
  orderId: string,
  sellerId: string,
  riderId: string,
  detectedByGps = false,
) {
  const firstArrival = await claimArrival(orderId, sellerId, riderId);
  if (detectedByGps && !firstArrival) return null;
  try {
    return await generateSellerPickupOtp(orderId, sellerId);
  } finally {
    const order: any = await orders.findById(orderId).lean();
    if (io && order) {
      const event = { orderId: String(orderId), orderNumber: order.orderNumber, sellerId: String(sellerId) };
      io.to(`seller-${sellerId}`).emit("pickup-otp-sent", {
        ...event,
        message: "Delivery partner is requesting pickup OTP",
      });
      io.to(`delivery-${riderId}`).emit("pickup-otp-requested", event);
      if (firstArrival) {
        io.to(`order-${orderId}`).emit("rider-arrived", event);
        await notifySellersOfOrderUpdate(io, order, "RIDER_ARRIVED", String(sellerId));
      }
    }
  }
}

/**
 * Handle one GPS position of the rider for one order: pass it to everyone
 * following the order, save it now and then, and detect arrival at the store.
 * Returns null when the order isn't this rider's or is finished.
 */
export async function recordRiderLocation(
  io: SocketIOServer | null,
  orderId: string,
  riderId: string,
  latitude: number,
  longitude: number,
) {
  if (!isValidCoords(latitude, longitude) || !mongoose.isValidObjectId(orderId)) return null;

  const order: any = await orders
    .findOne({ _id: orderId, deliveryBoy: riderId, status: { $nin: FINISHED_STATUSES } })
    .select("deliveryAddress status pickupLocations sellerPickups")
    .lean();
  if (!order) return null;

  const beforePickup = order.status !== "Out for Delivery";
  const pendingStores: PickupPoint[] = beforePickup
    ? (await getOrderPickupPoints(order)).filter((p) => !findPickup(order, p.sellerId)?.pickedUpAt)
    : [];

  const toCustomer = distanceAndEta(
    latitude,
    longitude,
    order.deliveryAddress?.latitude,
    order.deliveryAddress?.longitude,
  );
  const stores = pendingStores
    .map((p) => ({ sellerId: p.sellerId, ...distanceAndEta(latitude, longitude, p.latitude, p.longitude) }))
    .sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  const toStore = stores[0] || null;

  let status = "idle"; // same values as DeliveryTracking.status
  if (!beforePickup) {
    const near = toCustomer.distance !== null && toCustomer.distance < NEAR_CUSTOMER_METERS;
    status = near ? "nearby" : "in_transit";
  }

  const location = { latitude, longitude, timestamp: new Date() };
  // distance/eta are to the customer; store* to the next pickup, if any is left
  const update = {
    orderId: String(orderId),
    location,
    distance: toCustomer.distance,
    eta: toCustomer.eta,
    storeDistance: toStore?.distance ?? null,
    storeEta: toStore?.eta ?? null,
    status,
  };
  io?.to(`order-${orderId}`).emit("location-update", update);

  if (Date.now() - (lastSavedAt.get(String(orderId)) || 0) >= LOCATION_SAVE_INTERVAL_MS) {
    lastSavedAt.set(String(orderId), Date.now());
    await trackings.updateOne(
      { order: orderId },
      {
        $set: {
          deliveryBoy: riderId,
          latitude,
          longitude,
          currentLocation: location,
          status,
          ...(toCustomer.distance !== null && { distance: toCustomer.distance, eta: toCustomer.eta }),
        },
        $push: { route: { $each: [{ lat: latitude, lng: longitude }], $slice: -50 } },
      },
      { upsert: true },
    );
  }

  for (const store of stores) {
    if (store.distance === null || store.distance > ARRIVAL_RADIUS_KM * 1000) continue;
    if (!io || findPickup(order, store.sellerId)?.arrivedAt) continue;
    try {
      await requestPickupOtp(io, String(orderId), store.sellerId, String(riderId), true);
    } catch (error: any) {
      // The arrival is saved; the rider can still ask for the OTP by hand
      console.error(`Could not request pickup OTP for order ${orderId}:`, error.message);
    }
  }

  return update;
}

/** Same, for every order the rider is carrying (app open on any screen) */
export async function recordRiderLocationForActiveOrders(
  io: SocketIOServer | null,
  riderId: string,
  latitude: number,
  longitude: number,
) {
  const active = await orders
    .find({ deliveryBoy: riderId, status: { $in: RIDER_ACTIVE_STATUSES } })
    .sort({ assignedAt: -1 })
    .limit(10)
    .select("_id")
    .lean();
  await Promise.all(
    active.map((o: any) => recordRiderLocation(io, String(o._id), riderId, latitude, longitude)),
  );
}

/** A new rider starts over: forget the previous rider's arrival and unused OTP */
export function resetPendingPickups(order: any) {
  for (const pickup of order.sellerPickups || []) {
    if (pickup.pickedUpAt) continue;
    pickup.arrivedAt = undefined;
    pickup.pickupOtp = undefined;
    pickup.pickupOtpExpiresAt = undefined;
    pickup.pickupOtpLastSentAt = undefined;
    pickup.pickupOtpVerified = false;
  }
}

/**
 * Rider, stops and times for the journey panel on the seller and admin order
 * pages. With sellerId, only that seller's own pickup is included.
 */
export async function getRiderJourney(order: any, sellerId?: string) {
  if (!order.deliveryBoy) return null;
  const riderId = order.deliveryBoy._id || order.deliveryBoy;
  const [rider, points]: [any, PickupPoint[]] = await Promise.all([
    (Delivery as mongoose.Model<any>).findById(riderId).select("name mobile vehicleNumber").lean(),
    getOrderPickupPoints(order),
  ]) as any;
  const address = order.deliveryAddress;
  return {
    status: order.status,
    rider: rider && { name: rider.name, mobile: rider.mobile, vehicleNumber: rider.vehicleNumber },
    assignedAt: order.assignedAt,
    deliveredAt: order.deliveredAt,
    pickups: points
      .filter((p) => !sellerId || p.sellerId === String(sellerId))
      .map((p) => {
        const pickup = findPickup(order, p.sellerId);
        return { ...p, arrivedAt: pickup?.arrivedAt, pickedUpAt: pickup?.pickedUpAt };
      }),
    customer: isValidCoords(address?.latitude, address?.longitude)
      ? { latitude: address.latitude, longitude: address.longitude }
      : null,
  };
}
