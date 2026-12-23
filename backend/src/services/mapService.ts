import axios from "axios";
import AppSettings from "../models/AppSettings";
import Order from "../models/Order";
import { calculateDistance } from "../utils/locationHelper";
import { getOrderPickupPoints, isValidCoords } from "./pickupLocationService";

interface LatLng {
  lat: number;
  lng: number;
}

export interface RouteDistance {
  km: number;
  /** false when Google Maps gave no route and km is a straight line */
  isRoad: boolean;
}

/**
 * Road distance from each origin to one destination, using the Google Maps
 * Distance Matrix API. Never throws: an origin without a route falls back to
 * the straight-line distance with isRoad = false.
 */
export const getRoadDistances = async (
  origins: LatLng[],
  destination: LatLng,
): Promise<RouteDistance[]> => {
  const straightLine = (o: LatLng): RouteDistance => ({
    km: Number(calculateDistance(o.lat, o.lng, destination.lat, destination.lng).toFixed(2)),
    isRoad: false,
  });
  if (!origins.length) return [];

  try {
    const settings = await AppSettings.getSettings();
    const key = settings.deliveryConfig?.googleMapsKey || process.env.GOOGLE_MAPS_API_KEY;
    if (!key) {
      console.error("[RoadDistance] No Google Maps API key is set; using straight-line distance");
      return origins.map(straightLine);
    }

    const { data } = await axios.get("https://maps.googleapis.com/maps/api/distancematrix/json", {
      params: {
        origins: origins.map((o) => `${o.lat},${o.lng}`).join("|"),
        destinations: `${destination.lat},${destination.lng}`,
        key,
      },
      timeout: 5000,
    });
    if (data.status !== "OK") {
      console.error(`[RoadDistance] Google Maps error: ${data.status} ${data.error_message || ""}`);
      return origins.map(straightLine);
    }
    return origins.map((origin, i) => {
      const element = data.rows?.[i]?.elements?.[0];
      return element?.status === "OK"
        ? { km: element.distance.value / 1000, isRoad: true }
        : straightLine(origin);
    });
  } catch (error: any) {
    console.error("[RoadDistance] Google Maps request failed:", error.message);
    return origins.map(straightLine);
  }
};

/** Longest of several routes, as saved on an order */
export const longestRoute = (routes: RouteDistance[]) => ({
  deliveryDistanceKm: routes.length ? Math.max(...routes.map((r) => r.km)) : 0,
  deliveryDistanceSource: (routes.length > 0 && routes.every((r) => r.isRoad)
    ? "road"
    : "straight_line") as "road" | "straight_line",
});

/**
 * Rider pay uses the store -> customer road distance. If it could not be
 * fetched when the order was placed, try again and save it on the order.
 * The customer's delivery fee is already fixed and does not change.
 */
export const ensureRoadDistance = async (order: any): Promise<void> => {
  if (order.deliveryDistanceSource === "road") return;
  const lat = order.deliveryAddress?.latitude;
  const lng = order.deliveryAddress?.longitude;
  if (!isValidCoords(lat, lng)) return;
  try {
    const points = await getOrderPickupPoints(order);
    const distance = longestRoute(
      await getRoadDistances(points.map((p) => ({ lat: p.latitude, lng: p.longitude })), { lat, lng }),
    );
    if (distance.deliveryDistanceSource !== "road") return;
    await Order.updateOne({ _id: order._id }, { $set: distance });
    Object.assign(order, distance);
  } catch (error) {
    console.error(`[RoadDistance] Could not update order ${order._id}:`, error);
  }
};
