import mongoose from "mongoose";
import AppSettings from "../models/AppSettings";
import GstPayment from "../models/GstPayment";
import OrderItem from "../models/OrderItem";
import PlatformWallet from "../models/PlatformWallet";
import Seller from "../models/Seller";
import WalletTransaction from "../models/WalletTransaction";
import { getOwnGstin, getSavedGstin } from "../utils/gst";
import {
  createRazorpayOrder,
  ensurePaymentCaptured,
  fetchRazorpayOrderPayments,
  verifyPaymentSignature,
} from "./paymentService";

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** A problem the person can act on; its message is safe to show. */
export class GstError extends Error {
  isGstError = true;
}

type Session = mongoose.ClientSession | null;

interface GstTotals {
  due: number;
  collected: number;
  pending: number;
  /** Collected on items that were returned afterwards; it covers the next GST due */
  credit: number;
}

const SELLER_GST_FIELDS = "gstNumber taxNumber gstDocument";

/** Items of sellers with their own GST number are paid to the government by the seller, not to the admin */
const split = (items: any[]) => ({
  owed: items.filter((item) => item.gstPaidBy === "Admin"),
  own: items.filter((item) => item.gstPaidBy === "Seller"),
});
const sumGst = (items: any[]) => round(items.reduce((sum, item) => sum + item.gst, 0));

const toTotals = (due: number, collected: number): GstTotals => ({
  due: round(due),
  collected: round(collected),
  pending: Math.max(0, round(due - collected)),
  credit: Math.max(0, round(collected - due)),
});

/**
 * Delivered items with GST, oldest delivery first, and who pays that GST. The amount and
 * the payer are the ones saved when the order was placed. Returned and cancelled items
 * have no GST to pay.
 */
const getTaxedItems = async (sellerId?: string, session: Session = null): Promise<any[]> => {
  const items = await OrderItem.aggregate([
    {
      $match: {
        taxAmount: { $gt: 0 },
        status: { $nin: ["Cancelled", "Returned"] },
        ...(sellerId && { seller: new mongoose.Types.ObjectId(sellerId) }),
      },
    },
    {
      $lookup: {
        from: "orders",
        localField: "order",
        foreignField: "_id",
        // An order can be marked Returned while only some of its items were
        pipeline: [
          { $match: { status: { $in: ["Delivered", "Returned"] } } },
          { $project: { deliveredAt: { $ifNull: ["$deliveredAt", "$updatedAt"] } } },
        ],
        as: "orderData",
      },
    },
    { $unwind: "$orderData" },
    { $sort: { "orderData.deliveredAt": 1, _id: 1 } },
    {
      $project: {
        seller: 1, product: 1, productName: 1, variationName: 1,
        quantity: 1, total: 1, taxPercentage: 1, taxAmount: 1, gstPaidBy: 1,
      },
    },
  ]).session(session);

  // Orders from before the payer was saved follow the seller's GST details
  const unknown = [...new Set(items.filter((item) => !item.gstPaidBy).map((item) => String(item.seller)))];
  const sellers = unknown.length
    ? await Seller.find({ _id: { $in: unknown } }).select(SELLER_GST_FIELDS).session(session).lean()
    : [];
  const withOwnGst = new Set(sellers.filter((seller) => getOwnGstin(seller)).map((seller: any) => String(seller._id)));

  return items.map((item) => ({
    ...item,
    gst: round(item.taxAmount),
    gstPaidBy: item.gstPaidBy || (withOwnGst.has(String(item.seller)) ? "Seller" : "Admin"),
  }));
};

const getCollected = async (sellerId?: string, session: Session = null): Promise<Map<string, number>> => {
  const rows = await GstPayment.aggregate([
    { $match: { status: "Completed", ...(sellerId && { seller: new mongoose.Types.ObjectId(sellerId) }) } },
    { $group: { _id: "$seller", total: { $sum: "$amount" } } },
  ]).session(session);
  return new Map(rows.map((row) => [String(row._id), round(row.total)]));
};

const getSellerTotals = async (sellerId: string, session: Session = null): Promise<GstTotals> => {
  const { owed } = split(await getTaxedItems(sellerId, session));
  const collected = await getCollected(sellerId, session);
  return toTotals(sumGst(owed), collected.get(sellerId) || 0);
};

/** The seller's wallet, with pending GST held back from withdrawals and payouts */
export const getSellerFunds = async (sellerId: string, session: Session = null) => {
  const seller: any = await Seller.findById(sellerId).select("balance").session(session).lean();
  if (!seller) throw new GstError("Seller not found");
  const balance = round(seller.balance || 0);
  const { pending } = await getSellerTotals(sellerId, session);
  return { balance, gstOnHold: pending, withdrawable: Math.max(0, round(balance - pending)) };
};

/**
 * Save who pays the GST on orders from before that was recorded. Must run before a seller's
 * GST details change, so that the change only affects new orders.
 */
export const fixGstPayerOfPastItems = async (sellerId: string) => {
  const seller = await Seller.findById(sellerId).select(SELLER_GST_FIELDS).lean();
  if (!seller) return;
  const gstin = getOwnGstin(seller);
  await OrderItem.updateMany(
    { seller: sellerId, gstPaidBy: { $exists: false } },
    { $set: gstin ? { gstPaidBy: "Seller", sellerGstin: gstin } : { gstPaidBy: "Admin" } }
  );
};

/**
 * Whose GST number applies to each taxed item, for invoices, by order item id. The number is
 * empty when the admin has not saved one in the billing settings.
 */
export const getInvoiceGst = async (items: any[]) => {
  const taxed = items.filter((item) => item?.taxAmount > 0);
  const result = new Map<string, { name: string; gstin: string }>();
  if (!taxed.length) return result;

  const sellerIdOf = (item: any) => String(item.seller?._id || item.seller);
  const [sellers, settings] = await Promise.all([
    Seller.find({ _id: { $in: [...new Set(taxed.map(sellerIdOf))] } }).select(`storeName ${SELLER_GST_FIELDS}`).lean(),
    AppSettings.findOne().select("companyGstin").lean(),
  ]);
  const sellerById = new Map(sellers.map((seller: any) => [String(seller._id), seller]));

  for (const item of taxed) {
    const seller = sellerById.get(sellerIdOf(item));
    // Orders from before the payer was saved follow the seller's GST details
    const ownGstin = item.gstPaidBy ? item.gstPaidBy === "Seller" && item.sellerGstin : getOwnGstin(seller);
    result.set(
      String(item._id),
      ownGstin
        ? { name: seller?.storeName || "Seller", gstin: ownGstin }
        : { name: "Vrushahi Market", gstin: settings?.companyGstin || "" }
    );
  }
  return result;
};

/** Every seller with GST due or collected, the largest pending amount first */
export const getGstOverview = async () => {
  const [items, collected] = await Promise.all([getTaxedItems(), getCollected()]);

  const bySeller = new Map<string, { due: number; sales: number; own: number }>();
  for (const item of items) {
    const row = bySeller.get(String(item.seller)) || { due: 0, sales: 0, own: 0 };
    if (item.gstPaidBy === "Seller") row.own += item.gst;
    else row.due += item.gst;
    row.sales += item.total;
    bySeller.set(String(item.seller), row);
  }

  const ids = [...new Set([...bySeller.keys(), ...collected.keys()])];
  const sellers = await Seller.find({ _id: { $in: ids } })
    .select(`storeName sellerName mobile balance ${SELLER_GST_FIELDS}`)
    .lean();
  const details = new Map(sellers.map((seller: any) => [String(seller._id), seller]));

  const rows = ids
    .map((id) => {
      const seller: any = details.get(id);
      return {
        sellerId: id,
        storeName: seller?.storeName || seller?.sellerName || "Deleted seller",
        sellerName: seller?.sellerName || "",
        mobile: seller?.mobile || "",
        ownGstin: getOwnGstin(seller),
        ownGst: round(bySeller.get(id)?.own || 0),
        availableEarnings: Math.max(0, round(seller?.balance || 0)),
        taxedSales: round(bySeller.get(id)?.sales || 0),
        ...toTotals(bySeller.get(id)?.due || 0, collected.get(id) || 0),
      };
    })
    .sort((a, b) => b.pending - a.pending || b.due - a.due);

  const sum = (key: keyof GstTotals | "ownGst") => round(rows.reduce((total, row) => total + row[key], 0));
  return {
    totals: { due: sum("due"), collected: sum("collected"), pending: sum("pending"), credit: sum("credit"), ownGst: sum("ownGst") },
    sellers: rows,
  };
};

/** Pending GST per seller id */
export const getPendingGstBySeller = async (): Promise<Map<string, number>> => {
  const { sellers } = await getGstOverview();
  return new Map(sellers.map((seller) => [seller.sellerId, seller.pending]));
};

/** GST of one seller: totals, product by product, and the payments made so far */
export const getSellerGst = async (sellerId: string) => {
  const [items, collectedMap, seller, payments] = await Promise.all([
    getTaxedItems(sellerId),
    getCollected(sellerId),
    Seller.findById(sellerId).select(`balance ${SELLER_GST_FIELDS}`).lean(),
    GstPayment.find({ seller: sellerId, status: "Completed" })
      .select("amount method note razorpayPaymentId paidAt")
      .sort({ paidAt: -1 })
      .limit(100)
      .lean(),
  ]);
  if (!seller) throw new GstError("Seller not found");

  const { owed, own } = split(items);
  const collected = collectedMap.get(sellerId) || 0;
  // Payments are not tied to a product: they clear the oldest deliveries first
  let left = collected;
  const products = new Map<string, any>();
  for (const item of items) {
    const ownGst = item.gstPaidBy === "Seller";
    const paid = ownGst ? 0 : Math.min(left, item.gst);
    left = round(left - paid);

    const key = [item.product, item.variationName || "", item.taxPercentage, item.gstPaidBy].join("|");
    const row = products.get(key) || {
      key,
      productName: item.productName,
      variationName: item.variationName || "",
      gstRate: item.taxPercentage || 0,
      paidBy: item.gstPaidBy,
      quantity: 0, sales: 0, due: 0, collected: 0,
    };
    row.quantity += item.quantity;
    row.sales = round(row.sales + item.total);
    row.due = round(row.due + item.gst);
    row.collected = round(row.collected + paid);
    products.set(key, row);
  }

  return {
    totals: { ...toTotals(sumGst(owed), collected), ownGst: sumGst(own) },
    ownGstin: getOwnGstin(seller),
    // A number was entered but it can't be used, so the admin's GST applies
    gstinNotAccepted: !getOwnGstin(seller) && !!getSavedGstin(seller),
    availableEarnings: Math.max(0, round((seller as any).balance || 0)),
    products: [...products.values()]
      .map((row) => ({ ...row, pending: row.paidBy === "Seller" ? 0 : round(row.due - row.collected) }))
      .sort((a, b) => b.pending - a.pending || b.due - a.due),
    payments,
  };
};

/** The admin takes pending GST from the seller's earnings, or records cash the seller handed over */
export const collectGst = async (input: {
  sellerId: string;
  amount: number;
  method: "Earnings" | "Cash";
  adminId: string;
  note?: string;
}) => {
  const { sellerId, method } = input;
  const amount = round(input.amount);
  if (!(amount > 0)) throw new GstError("Enter an amount greater than 0");
  await PlatformWallet.getWallet(); // make sure it exists before the transaction

  await mongoose.connection.transaction(async (session) => {
    // Writing to the seller first makes two collections at the same moment run one after the other
    const seller: any = await Seller.findByIdAndUpdate(
      sellerId,
      { $set: { updatedAt: new Date() } },
      { new: true, session }
    ).select("balance");
    if (!seller) throw new GstError("Seller not found");

    const { pending } = await getSellerTotals(sellerId, session);
    if (amount > pending) throw new GstError(`Only ₹${pending.toFixed(2)} GST is pending from this seller`);

    const [payment] = await GstPayment.create(
      [{
        seller: sellerId,
        amount,
        method,
        status: "Completed",
        note: input.note,
        recordedBy: input.adminId,
        paidAt: new Date(),
      }],
      { session }
    );

    if (method === "Cash") {
      await PlatformWallet.updateOne({}, { $inc: { currentPlatformBalance: amount } }, { session });
      return;
    }

    const available = Math.max(0, round(seller.balance || 0));
    if (amount > available) {
      throw new GstError(`The seller has only ₹${available.toFixed(2)} available earnings`);
    }
    await Seller.updateOne({ _id: sellerId }, { $inc: { balance: -amount } }, { session });
    await WalletTransaction.create(
      [{
        userId: sellerId,
        userType: "SELLER",
        amount,
        // Not "Debit": those are added up as money paid out to sellers
        type: "Settlement",
        description: "GST deducted by admin from earnings",
        status: "Completed",
        reference: `GST-${payment._id}`,
      }],
      { session }
    );
    await PlatformWallet.updateOne(
      {},
      [{ $set: { sellerPendingPayouts: { $max: [0, { $subtract: ["$sellerPendingPayouts", amount] }] } } }],
      { session }
    );
  });
};

/** Start a Razorpay payment for a seller's pending GST; the server decides what can be paid */
export const startGstPayment = async (sellerId: string, requested?: number) => {
  const { pending } = await getSellerTotals(sellerId);
  const amount = requested === undefined ? pending : round(requested);
  if (pending <= 0) throw new GstError("You have no pending GST");
  if (!(amount >= 1)) throw new GstError("The minimum online payment is ₹1");
  if (amount > pending) throw new GstError(`Only ₹${pending.toFixed(2)} GST is pending`);

  const order = await createRazorpayOrder(`gst_${sellerId.slice(-10)}_${Date.now()}`, amount);
  if (!order.success || !order.data) throw new GstError(order.message || "Could not start the payment");

  await GstPayment.create({
    seller: sellerId,
    amount,
    method: "Razorpay",
    status: "Created",
    razorpayOrderId: order.data.razorpayOrderId,
  });
  const { razorpayOrderId, razorpayKey, amount: amountInPaise, currency } = order.data;
  return { razorpayOrderId, razorpayKey, amount: amountInPaise, currency };
};

/**
 * Count a paid Razorpay payment. The app, the webhook and the recovery below can all
 * report the same payment; it is only counted once. Returns false if it isn't a GST payment.
 */
export const completeGstPayment = async (razorpayOrderId: string, razorpayPaymentId: string): Promise<boolean> => {
  if (!razorpayOrderId) return false;
  const pending = await GstPayment.findOne({ razorpayOrderId });
  if (!pending) return false;
  if (pending.status === "Completed") return true;

  const payment = await ensurePaymentCaptured(razorpayPaymentId);
  if (payment.order_id !== razorpayOrderId) throw new GstError("This payment belongs to another order");

  await PlatformWallet.getWallet();
  await mongoose.connection.transaction(async (session) => {
    const completed = await GstPayment.findOneAndUpdate(
      { _id: pending._id, status: "Created" },
      { $set: { status: "Completed", razorpayPaymentId, amount: round(payment.amount / 100), paidAt: new Date() } },
      { new: true, session }
    );
    if (!completed) return;
    // Lets an admin collecting at the same moment see this payment
    await Seller.updateOne({ _id: pending.seller }, { $set: { updatedAt: new Date() } }, { session });
    await PlatformWallet.updateOne({}, { $inc: { currentPlatformBalance: completed.amount } }, { session });
  });
  return true;
};

/** Payment result sent by the seller's app */
export const verifyGstPayment = async (
  sellerId: string,
  details: { razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string }
) => {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = details;
  if (!verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
    throw new GstError("Payment could not be verified");
  }
  if (!(await GstPayment.exists({ razorpayOrderId, seller: sellerId }))) throw new GstError("Payment not found");
  await completeGstPayment(razorpayOrderId, razorpayPaymentId);
};

/** Count recent payments that were made but never reported, e.g. because the app was closed */
export const recoverGstPayments = async (sellerId: string) => {
  const open = await GstPayment.find({
    seller: sellerId,
    status: "Created",
    createdAt: { $gte: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000) },
  }).sort({ createdAt: -1 }).limit(3);

  await Promise.all(open.map(async (entry) => {
    try {
      const payments = await fetchRazorpayOrderPayments(entry.razorpayOrderId!);
      const paid = payments.find((p) => ["captured", "authorized"].includes(p.status));
      if (paid) await completeGstPayment(entry.razorpayOrderId!, paid.id);
    } catch (error: any) {
      console.warn(`[GST] Could not check payment ${entry.razorpayOrderId}:`, error?.error?.description || error?.message);
    }
  }));
};
