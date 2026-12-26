import mongoose from "mongoose";
import Commission from "../models/Commission";
import Order from "../models/Order";
import WalletTransaction from "../models/WalletTransaction";
import { getOrderNumber } from "../utils/orderNumber";

const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar day in India (YYYY-MM-DD), whatever timezone the server runs in */
export const getIndiaDay = (date: Date = new Date()): string =>
  new Date(date.getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);

/** Date and time in India (YYYY-MM-DD HH:mm:ss) */
export const getIndiaDateTime = (date: Date): string =>
  new Date(date.getTime() + INDIA_OFFSET_MS).toISOString().replace("T", " ").slice(0, 19);

/** First and last moment of today in India */
export const getIndiaToday = () => {
  const start = new Date(new Date(`${getIndiaDay()}T00:00:00.000Z`).getTime() - INDIA_OFFSET_MS);
  return { start, end: new Date(start.getTime() + DAY_MS - 1) };
};

const round = (amount: number) => Math.round(amount * 100) / 100;

// A delivered order that the customer later returned was still a delivery
export const DELIVERED_STATUSES = ["Delivered", "Returned"];

/**
 * How many orders a rider has ever delivered. Includes orders returned after delivery and
 * paid deliveries whose order was deleted since, so it matches the rider's earnings.
 */
export const getRiderDeliveryCount = async (riderId: string): Promise<number> => {
  const deliveryBoy = new mongoose.Types.ObjectId(riderId);
  const [orders, paidOrders] = await Promise.all([
    Order.find({
      deliveryBoy,
      $or: [{ status: "Delivered" }, { status: "Returned", deliveredAt: { $ne: null } }],
    } as any)
      .select("_id")
      .lean(),
    Commission.distinct("order", { deliveryBoy, type: "DELIVERY_BOY", status: "Paid" }),
  ]);
  return new Set([...orders.map((o: any) => String(o._id)), ...paidOrders.map(String)]).size;
};

export interface RiderEarning {
  id: any;
  kind: "delivery" | "return";
  orderId?: string;
  description?: string;
  amount: number;
  orderAmount?: number;
  status: string;
  paidAt?: Date;
  createdAt: Date;
}

/**
 * Everything a rider has earned: the recorded pay of each delivery plus return
 * pickup fees. The home page, earnings page and wallet all use this, so they
 * always show the same amounts.
 */
export const getRiderEarnings = async (riderId: string) => {
  const [commissions, returnFees] = await Promise.all([
    Commission.find({ deliveryBoy: riderId, type: "DELIVERY_BOY", status: { $ne: "Cancelled" } })
      .populate("order", "orderNumber")
      .lean(),
    WalletTransaction.find({
      userId: riderId,
      userType: "DELIVERY_BOY",
      type: "Credit",
      status: "Completed",
      referenceType: "Return",
    }).lean(),
  ]);

  const entries: RiderEarning[] = [
    ...commissions.map((c: any) => ({
      id: c._id,
      kind: "delivery" as const,
      orderId: getOrderNumber(c.order),
      amount: c.commissionAmount || 0,
      orderAmount: c.orderAmount,
      status: c.status,
      paidAt: c.paidAt,
      createdAt: c.createdAt,
    })),
    ...returnFees.map((t: any) => ({
      id: t._id,
      kind: "return" as const,
      description: t.description,
      amount: t.amount || 0,
      status: "Paid",
      paidAt: t.createdAt,
      createdAt: t.createdAt,
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const paid = entries.filter((e) => e.status === "Paid");
  const sum = (list: RiderEarning[]) => round(list.reduce((total, e) => total + e.amount, 0));

  const byDay = new Map<string, { amount: number; deliveries: number }>();
  for (const entry of paid) {
    const day = getIndiaDay(new Date(entry.paidAt || entry.createdAt));
    const total = byDay.get(day) || { amount: 0, deliveries: 0 };
    total.amount = round(total.amount + entry.amount);
    if (entry.kind === "delivery") total.deliveries += 1;
    byDay.set(day, total);
  }

  return {
    entries,
    total: sum(paid),
    pending: sum(entries.filter((e) => e.status === "Pending")),
    today: byDay.get(getIndiaDay())?.amount || 0,
    days: Array.from(byDay, ([day, value]) => ({ day, ...value })).sort((a, b) =>
      b.day.localeCompare(a.day)
    ),
  };
};
