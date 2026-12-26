/**
 * Sets each rider's wallet balance to what their wallet history adds up to.
 *
 *   npx tsx src/scripts/fixRiderWalletBalances.ts           only shows the differences
 *   npx tsx src/scripts/fixRiderWalletBalances.ts --apply   saves the corrected balances
 */
import dotenv from "dotenv";
import mongoose from "mongoose";
import Delivery from "../models/Delivery";
import Order from "../models/Order";
import WalletTransaction from "../models/WalletTransaction";

dotenv.config();

const apply = process.argv.includes("--apply");
const round = (n: number) => Math.round(n * 100) / 100;

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI as string);
  const riders = await (Delivery as any).find().select("balance").lean();

  for (const rider of riders) {
    const history: any[] = await (WalletTransaction as any)
      .find({ userId: rider._id, userType: "DELIVERY_BOY", status: "Completed" })
      .lean();
    const stored = round(rider.balance || 0);

    if (!history.length) {
      if (stored) console.log(`${rider._id}: ₹${stored}, SKIPPED: no wallet history, check by hand`);
      continue;
    }

    const paidByQr = new Set(
      (
        await (Order as any)
          .find({ _id: { $in: history.map((t) => t.relatedOrder).filter(Boolean) }, paidVia: "ONLINE_QR" })
          .select("_id")
          .lean()
      ).map((o: any) => String(o._id))
    );

    let correct = 0;
    for (const t of history) {
      // The rider keeps this pay from the customer's cash, so it never enters the wallet
      const keptFromCash =
        /^Delivery earning for COD order/i.test(t.description) &&
        !/Paid via QR/i.test(t.description) &&
        !paidByQr.has(String(t.relatedOrder));
      // Older cash payments to the admin were saved as debits; they are not withdrawals
      const cashPaidToAdmin = /^Payout to Admin/i.test(t.description);
      if (t.type === "Credit" && !keptFromCash) correct += t.amount;
      if (t.type === "Debit" && !cashPaidToAdmin) correct -= t.amount;
    }
    correct = round(correct);

    if (Math.abs(correct - stored) < 0.01) continue;
    if (correct < 0) {
      console.log(`${rider._id}: ₹${stored}, SKIPPED: history adds up to ₹${correct}, check by hand`);
      continue;
    }
    if (!apply) {
      console.log(`${rider._id}: ₹${stored} -> ₹${correct}`);
      continue;
    }
    // Only if nothing changed the balance since it was read
    const saved = await (Delivery as any).updateOne(
      { _id: rider._id, balance: rider.balance },
      { $set: { balance: correct } }
    );
    console.log(`${rider._id}: ₹${stored} -> ₹${correct} ${saved.modifiedCount ? "saved" : "NOT saved, run again"}`);
  }
  console.log(apply ? "Done." : "Nothing was changed. Add --apply to save.");
};

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
