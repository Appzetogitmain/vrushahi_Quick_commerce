import AppSettings from "../models/AppSettings";
import Seller from "../models/Seller";
import { sendNotification } from "./notificationService";

const DEFAULT_SELLER_RADIUS_KM = 10;

/** Furthest any seller may deliver, set by the admin */
export async function getMaxSellerRadiusKm(): Promise<number> {
  return (await AppSettings.getSettings()).maxSellerRadiusKm;
}

/**
 * How riders are searched for: straight-line GPS distances from the store, and
 * how long each step (priority, then maximum radius) waits for someone to accept
 */
export async function getRiderSearchSettings(): Promise<{
  priorityKm: number;
  maxKm: number;
  acceptWindowMs: number;
}> {
  const settings = await AppSettings.getSettings();
  const maxKm = settings.riderMaxRadiusKm;
  return {
    priorityKm: Math.min(settings.riderPriorityRadiusKm, maxKm),
    maxKm,
    acceptWindowMs: settings.riderAcceptMinutes * 60 * 1000,
  };
}

/**
 * Radius that applies to a seller: their own choice, limited by the admin's
 * maximum. Worked out on use, so changing the maximum affects every seller at
 * once and never overwrites what the seller picked.
 */
export function getSellerRadiusKm(seller: any, maxSellerRadiusKm: number): number {
  return Math.min(seller?.serviceRadiusKm || DEFAULT_SELLER_RADIUS_KM, maxSellerRadiusKm);
}

/** Check a radius being saved for a seller */
export async function parseSellerRadius(
  value: any,
): Promise<{ radius: number; error?: undefined } | { radius?: undefined; error: string }> {
  const maxKm = await getMaxSellerRadiusKm();
  const radius = Number(value);
  if (!Number.isFinite(radius) || radius < 0.1 || radius > maxKm) {
    return { error: `Service radius must be between 0.1 and ${maxKm} kilometers` };
  }
  return { radius };
}

/** Tell every approved seller about a new maximum and the radius they now have */
export async function notifySellersOfMaxRadius(maxKm: number): Promise<void> {
  const sellers = await Seller.find({ status: "Approved" }).select("_id serviceRadiusKm").lean();
  const BATCH = 25;
  for (let i = 0; i < sellers.length; i += BATCH) {
    const results = await Promise.allSettled(
      sellers.slice(i, i + BATCH).map((seller: any) =>
        sendNotification(
          "Seller",
          String(seller._id),
          "Delivery radius updated",
          `The maximum delivery radius for all sellers is now ${maxKm} km. Your store delivers within ${getSellerRadiusKm(seller, maxKm)} km.`,
          { type: "Info", link: "/seller/account-settings", priority: "High" },
        ),
      ),
    );
    results.forEach((r) => {
      if (r.status === "rejected") console.error("Failed to notify a seller of the radius:", r.reason);
    });
  }
}
