import mongoose from "mongoose";
import Order from "../models/Order";
import PaymentModel, { IPayment } from "../models/Payment";
import { deductRefundFromPlatformWallet, returnRefundToPlatformWallet } from "./platformRefundService";

/** Holds an order while its automatic refund is being sent */
export const REFUND_LOCK = "AUTO_REFUND_IN_PROGRESS";
/** After this long, the server that was sending the refund must have stopped */
export const REFUND_LOCK_MS = 10 * 60 * 1000;

const Payment = PaymentModel as mongoose.Model<IPayment>;
const CANCELLED = ["Cancelled", "Rejected", "Failed"];
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Store shares of a payment can differ from it by a few paise */
export const covers = (amount: number, total: number) => amount >= total - 0.05;

type RefundStatus = "pending" | "processed" | "failed";

/** A refund as Razorpay describes it */
export interface RazorpayRefund {
  id: string;
  payment_id: string;
  amount: number; // paise
  status?: string;
  notes?: Record<string, unknown> | unknown[];
}

const toStatus = (status?: string): RefundStatus =>
  status === "processed" || status === "failed" ? status : "pending";

/** The Razorpay refunds of an order. Before they were listed, only the last one's id was kept. */
const listGatewayRefunds = (order: any): any[] => {
  if (order.gatewayRefunds?.length) return order.gatewayRefunds.map((r: any) => ({ ...(r.toObject?.() ?? r) }));
  if (order.adminRefundStatus !== "Refunded" || !order.adminRefundReference?.startsWith("rfnd_")) return [];
  return [{
    refundId: order.adminRefundReference,
    paymentId: order.paymentId,
    amount: order.adminRefundAmount ?? order.total,
    status: "processed",
    createdAt: order.adminRefundedAt,
  }];
};

const sumRefunds = (refunds: any[]) =>
  round(refunds.filter((r) => r.status !== "failed").reduce((sum, r) => sum + r.amount, 0));

/** What Razorpay has already sent back for this one store order */
export const getGatewayRefundedAmount = (order: any) => sumRefunds(listGatewayRefunds(order));

/**
 * The one store order a Razorpay refund belongs to, or null when that can't be known.
 * All stores of a multi-store order share one payment, so the refund has to name its store:
 * with the order id we send ourselves, or a store order number typed as a note in the dashboard.
 */
export const findRefundOrder = async (refund: RazorpayRefund): Promise<{ order: any | null; storeCount: number }> => {
  const known: any = await Order.findOne({ "gatewayRefunds.refundId": refund.id });
  if (known) return { order: known, storeCount: 1 };

  const stores: any[] = await Order.find({ paymentId: refund.payment_id, isParent: { $ne: true } });
  const recorded = stores.filter((o) => o.adminRefundReference === refund.id);
  if (recorded.length === 1) return { order: recorded[0], storeCount: stores.length };

  const notes = Object.values(refund.notes || {}).map((v) => String(v).trim().replace(/^#/, "").toLowerCase());
  const named = stores.filter((o) => notes.includes(String(o._id)) || notes.includes(String(o.orderNumber).toLowerCase()));
  if (named.length === 1) return { order: named[0], storeCount: stores.length };
  if (stores.length === 1) return { order: stores[0], storeCount: 1 };
  if (stores.length) return { order: null, storeCount: stores.length };

  // Paid after the order was cancelled: the payment was sent back without being put on the order
  const orderId = String((refund.notes as any)?.orderId || "");
  if (mongoose.isValidObjectId(orderId)) {
    const order: any = await Order.findById(orderId);
    if (order && CANCELLED.includes(order.status) && order.paymentStatus !== "Paid" && order.paymentStatus !== "Refunded") {
      return { order, storeCount: 1 };
    }
    return { order: null, storeCount: 0 };
  }
  const payment = await Payment.findOne({ razorpayPaymentId: refund.payment_id }).lean<any>();
  const order: any = payment && (await Order.findOne({ _id: payment.order, isParent: { $ne: true } }));
  return { order: order || null, storeCount: order ? 1 : 0 };
};

/** Keep the payment record in step with the refunds of all the stores that share it */
const updatePaymentRecord = async (razorpayPaymentId: string, session: mongoose.ClientSession) => {
  const payment: any = await Payment.findOne({ razorpayPaymentId }).session(session);
  if (!payment) return;
  const orders = await Order.find({ paymentId: razorpayPaymentId, isParent: { $ne: true } }).session(session);
  const refunded = round(orders.reduce((sum, order) => sum + getGatewayRefundedAmount(order), 0));
  payment.refundAmount = refunded;
  if (refunded > 0) {
    payment.refundedAt = new Date();
    if (covers(refunded, payment.amount)) payment.status = "Refunded";
    else if (payment.status === "Refunded") payment.status = "Completed";
  } else {
    payment.refundedAt = undefined;
    if (payment.status === "Refunded") payment.status = "Completed";
  }
  await payment.save({ session });
};

/**
 * Save what Razorpay says about a refund on the one store order it belongs to. Safe to repeat, in any order.
 * `failedNow` is true only the first time a refund turns out to have failed.
 */
export const recordGatewayRefund = async (orderId: string, refund: RazorpayRefund): Promise<{ isFailed: boolean; failedNow: boolean }> => {
  const status = toStatus(refund.status);
  const amount = round(refund.amount / 100);
  let result = { failedNow: false, isFailed: false, settledByAdmin: false };

  await mongoose.connection.transaction(async (session) => {
    // Writing the payment first makes refunds of the same payment wait for each other
    await Payment.updateOne(
      { razorpayPaymentId: refund.payment_id },
      { $currentDate: { updatedAt: true } },
      { session, timestamps: false }
    );
    const order: any = await Order.findOneAndUpdate(
      { _id: orderId },
      { $currentDate: { updatedAt: true } },
      { new: true, session, timestamps: false }
    );
    if (!order) throw new Error(`Order ${orderId} of refund ${refund.id} not found`);

    const refunds = listGatewayRefunds(order);
    let entry = refunds.find((r) => r.refundId === refund.id);
    // A failed refund stays failed, also when an older message about it arrives late
    const failedNow = status === "failed" && entry?.status !== "failed";
    if (!entry) {
      entry = { refundId: refund.id, paymentId: refund.payment_id, amount, status, createdAt: new Date() };
      refunds.push(entry);
    } else {
      entry.amount = amount;
      if (entry.status !== "failed" && status !== "pending") entry.status = status;
    }
    entry.updatedAt = new Date();

    const set: any = { gatewayRefunds: refunds };
    const unset: any = {};
    const reference = order.adminRefundReference || "";
    // The admin sent the money another way; Razorpay's refund is only listed next to it
    const settledByAdmin =
      order.adminRefundStatus === "Refunded" && !!reference && !refunds.some((r) => r.refundId === reference);

    if (!settledByAdmin) {
      const refunded = sumRefunds(refunds);
      const isComplete = refunded > 0 && covers(refunded, order.total);
      const isCancelled = CANCELLED.includes(order.status);
      const lastId = [...refunds].reverse().find((r) => r.status !== "failed")?.refundId || "";

      if (isComplete) set.paymentStatus = "Refunded";
      else if (order.paymentStatus === "Refunded") set.paymentStatus = "Paid";

      if (refunded > 0) {
        set.adminRefundAmount = refunded;
        set.adminRefundedAt = lastId === reference && order.adminRefundedAt ? order.adminRefundedAt : new Date();
      } else {
        unset.adminRefundAmount = 1;
        unset.adminRefundedAt = 1;
      }

      if (refunded > 0 && (isComplete || !isCancelled)) {
        set.adminRefundStatus = "Refunded";
        set.adminRefundReference = lastId;
        set.adminRefundNotes = `₹${refunded.toFixed(2)} refunded through Razorpay`;
      } else {
        // A cancelled order still has to be refunded, wholly or for the rest
        set.adminRefundStatus = isCancelled ? "Pending" : "Not Applicable";
        set.adminRefundReference = reference === REFUND_LOCK ? REFUND_LOCK : "";
        if (failedNow) set.adminRefundNotes = `Razorpay could not complete refund ${refund.id} of ₹${amount.toFixed(2)}`;
        else if (refunded > 0) set.adminRefundNotes = `₹${refunded.toFixed(2)} of ₹${order.total.toFixed(2)} refunded so far`;
      }
    }

    await Order.updateOne(
      { _id: orderId },
      { $set: set, ...(Object.keys(unset).length && { $unset: unset }) },
      { session }
    );
    await updatePaymentRecord(refund.payment_id, session);
    result = { failedNow, isFailed: entry.status === "failed", settledByAdmin };
  });

  // The refund itself is saved, so a problem with the balance must not undo that
  const wallet = result.isFailed
    ? result.settledByAdmin
      ? Promise.resolve()
      : returnRefundToPlatformWallet(orderId, refund.id)
    : deductRefundFromPlatformWallet({ orderId, amount, source: "gateway", key: refund.id, paymentId: refund.payment_id });
  await wallet.catch((err) => console.error(`[Refund] Admin wallet not updated for refund ${refund.id}:`, err));

  return { isFailed: result.isFailed, failedNow: result.failedNow };
};
