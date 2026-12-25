import mongoose from "mongoose";
import CashCollection from "../models/CashCollection";
import Commission from "../models/Commission";
import Delivery from "../models/Delivery";
import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import Seller from "../models/Seller";
import WalletTransaction from "../models/WalletTransaction";
import { getSellerHeldEarnings } from "./earningHoldService";
import { getPendingGstBySeller, getSellerFunds } from "./gstService";

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Debits that are money paid out to a seller. The others (cancelled orders, returns and
 * pickup fees, commission on cash orders) always carry a referenceType.
 */
export const PAYOUT_QUERY = { type: "Debit", referenceType: null };
/** Debits that take an earning back */
export const TAKEN_BACK_QUERY = { type: "Debit", referenceType: { $in: ["Refund", "Return"] } };

/** Delivered orders whose money went straight to the admin: paid online, or by the rider's QR */
const PAID_TO_ADMIN = {
  status: "Delivered",
  paymentStatus: "Paid",
  $or: [{ paymentMethod: { $ne: "COD" } }, { paidVia: "ONLINE_QR" }],
};

const sum = async (model: any, match: any, field: string): Promise<number> => {
  const [row] = await model.aggregate([{ $match: match }, { $group: { _id: null, total: { $sum: `$${field}` } } }]);
  return round(row?.total || 0);
};

/** Money the admin has received for all sellers' orders, and what is left of it after payouts */
export async function getAdminCash() {
  const [fromRiders, online, paidOut] = await Promise.all([
    // Offline payouts count once an admin approves them; old records have no status
    sum(CashCollection, { status: { $nin: ["Pending", "Rejected"] } }, "amount"),
    sum(Order, { ...PAID_TO_ADMIN, isParent: { $ne: true } }, "total"),
    sum(WalletTransaction, { userType: "SELLER", status: "Completed", ...PAYOUT_QUERY }, "amount"),
  ]);
  const received = round(fromRiders + online);
  return { received, left: Math.max(0, round(received - paidOut)) };
}

/** Value of one seller's delivered items that the admin has the money for */
async function getReceivedForSeller(sellerId: mongoose.Types.ObjectId) {
  const [row] = await OrderItem.aggregate([
    { $match: { seller: sellerId } },
    { $lookup: { from: "orders", localField: "order", foreignField: "_id", as: "orderData" } },
    { $unwind: "$orderData" },
    { $replaceRoot: { newRoot: { $mergeObjects: ["$orderData", { itemTotal: "$total" }] } } },
    { $match: PAID_TO_ADMIN },
    { $group: { _id: null, total: { $sum: "$itemTotal" } } },
  ]);
  // Cash orders the rider has paid for. Without a rider the seller kept the cash.
  const [cash] = await Commission.aggregate([
    { $match: { seller: sellerId, type: "SELLER", status: "Paid" } },
    { $lookup: { from: "orders", localField: "order", foreignField: "_id", as: "o" } },
    { $unwind: "$o" },
    { $match: { "o.paymentMethod": "COD", "o.paidVia": { $ne: "ONLINE_QR" }, "o.deliveryBoy": { $ne: null } } },
    { $group: { _id: null, total: { $sum: "$orderAmount" } } },
  ]);
  return round((row?.total || 0) + (cash?.total || 0));
}

/** Figures on the seller settlement page, for one seller or all of them */
export async function getSettlementStats(sellerId?: string) {
  const seller = sellerId ? new mongoose.Types.ObjectId(sellerId) : null;
  // Like the balances below, the ledger figures leave out sellers that were deleted
  const ledger = {
    userType: "SELLER",
    status: "Completed",
    userId: seller || { $in: await Seller.distinct("_id") },
  };

  const [credited, takenBack, alreadyPaid, adminCash, onHold] = await Promise.all([
    sum(WalletTransaction, { ...ledger, type: "Credit" }, "amount"),
    sum(WalletTransaction, { ...ledger, ...TAKEN_BACK_QUERY }, "amount"),
    sum(WalletTransaction, { ...ledger, ...PAYOUT_QUERY }, "amount"),
    getAdminCash(),
    sum(Seller, seller ? { _id: seller } : {}, "lockedBalance"),
  ]);

  let received = adminCash.received;
  let withdrawable = 0;
  let pendingCod = 0;
  if (sellerId && seller) {
    [received, { withdrawable }, { RIDER_CASH: pendingCod }] = await Promise.all([
      getReceivedForSeller(seller),
      getSellerFunds(sellerId),
      getSellerHeldEarnings(sellerId),
    ]);
  } else {
    const [sellers, pendingGst, owed] = await Promise.all([
      Seller.find({ balance: { $gt: 0 } }).select("balance").lean(),
      getPendingGstBySeller(),
      sum(Delivery, {}, "pendingAdminPayout"),
    ]);
    withdrawable = round(
      sellers.reduce((total, s: any) => total + Math.max(0, s.balance - (pendingGst.get(String(s._id)) || 0)), 0)
    );
    pendingCod = owed;
  }

  return {
    totalSellerEarnings: round(credited - takenBack),
    codReceived: received, // cash from riders and online payments
    alreadyPaid,
    onHold,
    // What sellers can be paid now: released earnings without pending GST
    availableToSettle: Math.min(withdrawable, adminCash.left),
    pendingCod,
    // Limit for a payout to any seller, whichever seller the page shows
    adminCashLeft: adminCash.left,
  };
}
