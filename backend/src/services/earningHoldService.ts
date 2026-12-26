import mongoose from "mongoose";
import Commission from "../models/Commission";
import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import Product from "../models/Product";
import Return from "../models/Return";
import WalletTransaction from "../models/WalletTransaction";

/** Return period of returnable products that don't set their own */
const DEFAULT_RETURN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const CANCELLED_STATUSES = ["Cancelled", "Rejected", "Failed"];

/**
 * Days a customer has to return a product; 0 means it can't be returned. Return requests and
 * the hold on sellers' earnings both use this. A deleted product gets the default period.
 */
export const getReturnDays = (product?: { isReturnable?: boolean; maxReturnDays?: number | null } | null): number => {
  if (!product) return DEFAULT_RETURN_DAYS;
  return product.isReturnable ? product.maxReturnDays ?? DEFAULT_RETURN_DAYS : 0;
};

export const getReturnPeriodEnd = (deliveredAt: Date, returnDays: number) =>
  new Date(new Date(deliveredAt).getTime() + returnDays * DAY_MS);

export interface EarningHold {
  /** What has to happen before the seller can use the money */
  reason: "DELIVERY" | "RIDER_CASH" | "RETURN_REQUEST" | "RETURN_PERIOD";
  /** When the return period ends; null until the order is delivered */
  returnPeriodEndsAt: Date | null;
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Why sellers' earnings are not in their wallet balance yet, by commission id.
 * Earnings already released, reversed or cancelled are left out. The seller's wallet and
 * the admin pages both use this, so they always give the same reason.
 */
export async function getEarningHolds(commissions: any[]): Promise<Map<string, EarningHold>> {
  const held = commissions.filter(
    // Commissions from before earnings were held have no releaseStatus
    (c) => c.type === "SELLER" && (c.releaseStatus ?? "Locked") === "Locked" && c.status !== "Cancelled",
  );
  const holds = new Map<string, EarningHold>();
  if (held.length === 0) return holds;

  const idOf = (ref: any) => ref?._id || ref;
  const itemIds = held.map((c) => idOf(c.orderItem)).filter(Boolean);
  const [orders, items, returns, lockedCredits]: [any[], any[], any[], any[]] = await Promise.all([
    (Order as mongoose.Model<any>)
      .find({ _id: { $in: held.map((c) => idOf(c.order)) } })
      .select("status deliveredAt")
      .lean(),
    (OrderItem as mongoose.Model<any>).find({ _id: { $in: itemIds } }).select("product").lean(),
    // The same requests that stop the release (see releaseExpiredEarnings)
    (Return as mongoose.Model<any>)
      .find({ orderItem: { $in: itemIds }, status: { $in: ["Pending", "Processing", "Approved"] } })
      .select("orderItem")
      .lean(),
    // Paid earnings from before earnings were held went straight to the wallet balance
    (WalletTransaction as mongoose.Model<any>).distinct("relatedCommission", {
      relatedCommission: { $in: held.filter((c) => c.status === "Paid").map((c) => c._id) },
      type: "Credit",
      isLocked: true,
    }),
  ]);
  const products: any[] = await (Product as mongoose.Model<any>)
    .find({ _id: { $in: items.map((i) => i.product) } })
    .select("isReturnable maxReturnDays")
    .lean();

  const orderById = new Map(orders.map((o) => [String(o._id), o]));
  const productByItem = new Map(items.map((i) => [String(i._id), String(i.product)]));
  const productById = new Map(products.map((p) => [String(p._id), p]));
  const itemsInReturn = new Set(returns.map((r) => String(r.orderItem)));
  const lockedIds = new Set(lockedCredits.map(String));

  for (const c of held) {
    const order = orderById.get(String(idOf(c.order)));
    if (c.status === "Paid" && !lockedIds.has(String(c._id))) continue;
    // Never paid out: the order was cancelled or no longer exists
    if (c.status === "Pending" && (!order || CANCELLED_STATUSES.includes(order.status))) continue;
    const itemId = String(idOf(c.orderItem));
    const returnPeriodEndsAt: Date | null =
      c.lockExpiresAt ||
      (order?.deliveredAt
        ? getReturnPeriodEnd(order.deliveredAt, getReturnDays(productById.get(productByItem.get(itemId) || "")))
        : null);

    let reason: EarningHold["reason"] = "RETURN_PERIOD";
    if (!returnPeriodEndsAt && order?.status !== "Delivered") reason = "DELIVERY";
    else if (itemsInReturn.has(itemId)) reason = "RETURN_REQUEST";
    else if (c.status === "Pending") reason = "RIDER_CASH";

    holds.set(String(c._id), { reason, returnPeriodEndsAt });
  }
  return holds;
}

/** What a seller will still receive, split by what it is waiting for */
export async function getSellerHeldEarnings(sellerId: string) {
  const commissions = await (Commission as mongoose.Model<any>)
    .find({ seller: sellerId, type: "SELLER", releaseStatus: { $in: ["Locked", null] }, status: { $ne: "Cancelled" } })
    .lean();
  const holds = await getEarningHolds(commissions);
  const totals = { total: 0, DELIVERY: 0, RIDER_CASH: 0, RETURN_REQUEST: 0, RETURN_PERIOD: 0 };
  for (const c of commissions) {
    const hold = holds.get(String(c._id));
    if (!hold) continue;
    const net = c.orderAmount - c.commissionAmount;
    totals.total = round(totals.total + net);
    totals[hold.reason] = round(totals[hold.reason] + net);
  }
  return totals;
}
