import mongoose from "mongoose";
import Seller from "../models/Seller";
import OrderItem from "../models/OrderItem";

export interface PickupPoint {
  sellerId: string;
  storeName: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  radiusKm: number;
}

const DEFAULT_RADIUS_KM = 10;

/** True for real coordinates; [0, 0] is the "never reported" placeholder */
export const isValidCoords = (lat: any, lng: any): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0);

/** Current coordinates of a seller, or null when none are saved */
export function getSellerCoords(seller: any): { lat: number; lng: number } | null {
  const coords = seller?.location?.coordinates;
  if (coords?.length === 2 && isValidCoords(coords[1], coords[0])) {
    return { lat: coords[1], lng: coords[0] };
  }
  const lat = parseFloat(seller?.latitude);
  const lng = parseFloat(seller?.longitude);
  return isValidCoords(lat, lng) ? { lat, lng } : null;
}

/** Copy of the seller's location to store on an order when it is placed */
export function buildPickupSnapshot(seller: any) {
  const coords = getSellerCoords(seller);
  if (!coords) return null;
  return {
    seller: seller._id as mongoose.Types.ObjectId,
    storeName: seller.storeName || "",
    address: seller.address || "",
    city: seller.city || "",
    latitude: coords.lat,
    longitude: coords.lng,
  };
}

/**
 * Where an order must be picked up. Uses the location saved when the order was
 * placed, so a seller who moves later doesn't change orders already running.
 * Orders placed before that was saved use the seller's current location.
 */
export async function getOrderPickupPoints(order: any): Promise<PickupPoint[]> {
  const sellerIds = await (OrderItem as mongoose.Model<any>).distinct("seller", {
    order: order._id,
  });
  const sellers = await (Seller as mongoose.Model<any>)
    .find({ _id: { $in: sellerIds } })
    .select("storeName address city latitude longitude location serviceRadiusKm")
    .lean();

  const points: PickupPoint[] = [];
  for (const seller of sellers as any[]) {
    const saved = (order.pickupLocations || []).find(
      (p: any) => String(p.seller) === String(seller._id),
    );
    const source = saved || buildPickupSnapshot(seller);
    if (!source) continue;
    points.push({
      sellerId: String(seller._id),
      storeName: source.storeName || seller.storeName || "",
      address: source.address,
      city: source.city,
      latitude: source.latitude,
      longitude: source.longitude,
      radiusKm: seller.serviceRadiusKm || DEFAULT_RADIUS_KM,
    });
  }
  return points;
}

/** Pickup point of one seller in an order */
export async function getOrderPickupPoint(order: any, sellerId: string) {
  const points = await getOrderPickupPoints(order);
  return points.find((p) => p.sellerId === String(sellerId)) || null;
}
