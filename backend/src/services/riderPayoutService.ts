import mongoose from "mongoose";
import AppSettings from "../models/AppSettings";
import CashCollection from "../models/CashCollection";
import Delivery from "../models/Delivery";
import PlatformWallet from "../models/PlatformWallet";
import WalletTransaction from "../models/WalletTransaction";
import { processPendingCODPayouts } from "./commissionService";

const round = (n: number) => Math.round(n * 100) / 100;

interface RiderPayout {
  deliveryBoyId: string;
  /** What the rider paid. This is the net amount owed: cash collected minus own earnings. */
  amount: number;
  /** Razorpay payment id (or offline payout id). The same one is never counted twice. */
  paymentId: string;
  remark: string;
  /** Refuse, instead of recording, a payment larger than what the rider owes */
  rejectOverpayment?: boolean;
  /** Offline payout being approved; without it a new collection record is created */
  collection?: any;
  collectedBy?: string;
  /** How the new collection record is saved, when it isn't a Razorpay payment */
  record?: { type: string; paymentMode?: string; referenceId?: string };
}

/**
 * A rider paid the admin the money owed for cash orders. Clears the matching
 * part of the rider's cash, unblocks the rider, and releases the sellers'
 * earnings of those orders. Everything is saved together or not at all.
 */
export async function settleRiderPayout(payout: RiderPayout) {
  const { deliveryBoyId, paymentId } = payout;
  const amount = round(payout.amount);
  const reference = `PAYOUT-${paymentId}`;
  if (!(amount > 0)) throw new Error("Invalid payout amount");

  const settings = await AppSettings.getSettings();
  await PlatformWallet.getWallet(); // make sure it exists before the transaction
  const session = await mongoose.startSession();
  let result = { alreadySettled: false, amount, pendingAdminPayout: 0, cashCollected: 0 };

  try {
    // Retried by MongoDB when another update touches the same rider meanwhile
    await session.withTransaction(async () => {
      const rider: any = await (Delivery as mongoose.Model<any>).findById(deliveryBoyId).session(session);
      if (!rider) throw new Error("Delivery boy not found");

      const known =
        (await (WalletTransaction as mongoose.Model<any>).findOne({ reference }).session(session)) ||
        (await (CashCollection as mongoose.Model<any>)
          .findOne({ referenceId: paymentId, status: "Completed" })
          .session(session));

      const pending = round(rider.pendingAdminPayout || 0);
      const cash = round(rider.cashCollected || 0);
      if (known) {
        result = { alreadySettled: true, amount, pendingAdminPayout: pending, cashCollected: cash };
        return;
      }
      if (payout.rejectOverpayment && amount > pending + 0.01) {
        throw new Error(`Payment of ₹${amount} is more than the ₹${pending} this rider owes`);
      }

      const cleared = Math.min(amount, pending);
      const excess = round(amount - cleared);
      const paidInFull = pending - cleared < 0.01;
      const newPending = paidInFull ? 0 : round(pending - cleared);
      const newCash = paidInFull ? 0 : round(Math.max(0, cash - (cleared * cash) / pending));
      const limit = rider.cashLimit || settings.riderCashLimit || 500;

      await (Delivery as mongoose.Model<any>).updateOne(
        { _id: rider._id },
        {
          $set: {
            pendingAdminPayout: newPending,
            cashCollected: newCash,
            ...(rider.paymentStatus === "Blocked" && newPending < limit && { paymentStatus: "Clear" }),
          },
        },
        { session },
      );

      await (WalletTransaction as mongoose.Model<any>).create(
        [
          {
            userId: rider._id,
            userType: "DELIVERY_BOY",
            amount,
            type: "Settlement",
            description: "Payout to Admin (COD Settlement)",
            status: "Completed",
            reference,
          },
        ],
        { session },
      );

      const wallet: any = await (PlatformWallet as mongoose.Model<any>).findOne().session(session);
      wallet.totalPlatformEarning += amount;
      wallet.currentPlatformBalance += amount;
      wallet.pendingFromDeliveryBoy = Math.max(0, round((wallet.pendingFromDeliveryBoy || 0) - cleared));
      await wallet.save({ session });

      if (payout.collection) {
        await (CashCollection as mongoose.Model<any>).updateOne(
          { _id: payout.collection._id },
          { $set: { status: "Completed", collectedBy: payout.collectedBy } },
          { session },
        );
      } else {
        await (CashCollection as mongoose.Model<any>).create(
          [
            {
              deliveryBoy: rider._id,
              amount,
              paymentMode: "UPI",
              type: "Online",
              status: "Completed",
              referenceId: paymentId,
              remark: excess > 0 ? `${payout.remark} (₹${excess} more than was owed)` : payout.remark,
              collectedBy: payout.collectedBy,
              collectedAt: new Date(),
              ...payout.record,
            },
          ],
          { session },
        );
      }

      await processPendingCODPayouts(String(rider._id), newPending, session);
      result = { alreadySettled: false, amount, pendingAdminPayout: newPending, cashCollected: newCash };
    });
    return result;
  } finally {
    await session.endSession();
  }
}
