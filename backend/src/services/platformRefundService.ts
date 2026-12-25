import mongoose from "mongoose";
import Order from "../models/Order";
import Payment from "../models/Payment";
import PlatformRefund from "../models/PlatformRefund";
import PlatformWallet from "../models/PlatformWallet";

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

interface RefundToDeduct {
  orderId: string;
  amount: number;
  /** "gateway": Razorpay made the refund. "admin": the admin recorded one they sent themselves. */
  source: "gateway" | "admin";
  /** Identifies this refund, so that reporting it again changes nothing */
  key: string;
  /** The Razorpay payment being refunded, if known */
  paymentId?: string;
}

/**
 * Take a refund that went through off the admin wallet balance, once.
 *
 * The admin may send a refund from the Razorpay dashboard and also record it in the panel. Both
 * reports then have the same order and amount, and count as one refund.
 *
 * Online payments that were never added to the balance are not deducted either: payments that
 * arrived after the order was cancelled, and those not confirmed through the checkout.
 */
export const deductRefundFromPlatformWallet = async (refund: RefundToDeduct) => {
  const amount = round(Number(refund.amount) || 0);
  if (amount <= 0) return;
  await PlatformWallet.getWallet(); // make sure it exists before the transaction

  const ownKey = refund.source === "gateway" ? "gatewayKey" : "adminKey";
  const otherKey = refund.source === "gateway" ? "adminKey" : "gatewayKey";

  await mongoose.connection.transaction(async (session) => {
    // Writing the order first makes reports about the same order wait for each other
    const order: any = await Order.findOneAndUpdate(
      { _id: refund.orderId },
      { $currentDate: { updatedAt: true } },
      { new: true, session, timestamps: false }
    );
    if (!order) return;
    // It failed before this was reached
    if (order.gatewayRefunds?.some((r: any) => r.refundId === refund.key && r.status === "failed")) return;

    if (await PlatformRefund.exists({ [ownKey]: refund.key }).session(session)) return;

    const paymentId = String(refund.paymentId || order.paymentId || "");
    if (paymentId.startsWith("pay_") && !(await Payment.exists({ razorpayPaymentId: paymentId }).session(session))) return;

    const sameRefund = await PlatformRefund.findOneAndUpdate(
      { order: order._id, amount, [ownKey]: { $exists: false }, [otherKey]: { $exists: true }, reversedAt: { $exists: false } },
      { $set: { [ownKey]: refund.key } },
      { session }
    );
    if (sameRefund) return;

    await PlatformRefund.create([{ key: refund.key, order: order._id, mainOrder: order.parentOrder || order._id, amount, [ownKey]: refund.key }], { session });
    await PlatformWallet.updateOne({}, { $inc: { currentPlatformBalance: -amount } }, { session });
  });
};

/** Put a refund that Razorpay could not complete back on the admin wallet balance, once */
export const returnRefundToPlatformWallet = async (orderId: string, refundId: string) => {
  await mongoose.connection.transaction(async (session) => {
    await Order.updateOne({ _id: orderId }, { $currentDate: { updatedAt: true } }, { session, timestamps: false });
    const refund = await PlatformRefund.findOneAndUpdate(
      { gatewayKey: refundId, reversedAt: { $exists: false } },
      // Freeing the admin's key lets the refund they send instead be deducted
      { $set: { reversedAt: new Date(), key: `failed:${refundId}` }, $unset: { adminKey: 1 } },
      { session }
    );
    if (refund) await PlatformWallet.updateOne({}, { $inc: { currentPlatformBalance: refund.amount } }, { session });
  });
};
