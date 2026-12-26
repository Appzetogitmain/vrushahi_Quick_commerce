import AppSettings from "../models/AppSettings";
import Commission from "../models/Commission";
import OrderItem from "../models/OrderItem";
import Return from "../models/Return";
import Seller from "../models/Seller";
import WalletTransaction from "../models/WalletTransaction";
import { getOrderNumber } from "../utils/orderNumber";
import { sendNotification } from "./notificationService";

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const idOf = (value: any) => String(value?._id || value || "");

/** "upcoming": will be taken if the return goes ahead. "none": nothing is taken. */
export type ChargeStatus = "deducted" | "upcoming" | "none";

/** What one return costs the seller */
export interface ReturnCharges {
  /** Paid to the rider who brings the product back */
  pickupFee: number;
  pickupFeeStatus: ChargeStatus;
  pickupFeeAt?: Date;
  /** The sale money (after commission) taken back because the customer is refunded */
  saleAmount: number;
  saleStatus: ChargeStatus;
  saleAt?: Date;
  /** False while the rider still has the cash of this order, so the sale is not in the wallet yet */
  saleCredited: boolean;
  deducted: number;
  upcoming: number;
}

export const getReturnPickupFee = async (): Promise<number> =>
  (await AppSettings.getSettings())?.returnPickupFee || 20;

/** What each return costs the seller, by return id. Deducted amounts come from the wallet history. */
export const getReturnCharges = async (returns: any[]): Promise<Map<string, ReturnCharges>> => {
  const result = new Map<string, ReturnCharges>();
  if (!returns.length) return result;

  const itemIds = returns.map((ret) => idOf(ret.orderItem)).filter(Boolean);
  const [currentFee, commissions, items] = await Promise.all([
    getReturnPickupFee(),
    Commission.find({ orderItem: { $in: itemIds }, type: "SELLER" }).lean(),
    OrderItem.find({ _id: { $in: itemIds } }).select("total").lean(),
  ]);
  const commissionByItem = new Map<string, any>(commissions.map((c: any) => [idOf(c.orderItem), c]));
  const itemById = new Map<string, any>(items.map((item: any) => [idOf(item), item]));

  // The pickup fee refers to the return, the sale money to its commission
  const debits = await WalletTransaction.find({
    userType: "SELLER",
    type: "Debit",
    referenceType: "Return",
    referenceId: { $in: [...returns.map((ret) => ret._id), ...commissions.map((c: any) => c._id)] },
  }).lean();
  const debitByRef = new Map<string, any>(debits.map((tx: any) => [String(tx.referenceId), tx]));

  for (const ret of returns) {
    const isClosed = ret.status === "Completed" || ret.status === "Rejected";

    const feeDebit = debitByRef.get(idOf(ret));
    const feeTaken = !!feeDebit || !!ret.riderPayoutProcessed;
    const pickupFeeStatus: ChargeStatus = feeTaken ? "deducted" : isClosed ? "none" : "upcoming";
    const pickupFee = pickupFeeStatus === "none" ? 0 : feeDebit?.amount ?? (ret.returnPickupFee || currentFee);

    const commission = commissionByItem.get(idOf(ret.orderItem));
    const saleDebit = commission && debitByRef.get(idOf(commission));
    const saleTaken = !!saleDebit || (ret.status === "Completed" && commission?.releaseStatus === "Reversed");
    const saleStatus: ChargeStatus = saleTaken ? "deducted" : isClosed ? "none" : "upcoming";
    const saleAmount =
      saleStatus === "none"
        ? 0
        : round(
            saleDebit?.amount ??
              (commission
                ? commission.orderAmount - commission.commissionAmount
                : itemById.get(idOf(ret.orderItem))?.total || 0)
          );

    const totalFor = (status: ChargeStatus) =>
      round((pickupFeeStatus === status ? pickupFee : 0) + (saleStatus === status ? saleAmount : 0));

    result.set(idOf(ret), {
      pickupFee,
      pickupFeeStatus,
      pickupFeeAt: feeDebit?.createdAt,
      saleAmount,
      saleStatus,
      saleAt: saleDebit?.createdAt,
      saleCredited: commission?.status !== "Pending",
      deducted: totalFor("deducted"),
      upcoming: totalFor("upcoming"),
    });
  }
  return result;
};

/** Return charges of every seller who had a return or whose wallet is below zero, for the admin */
export const getReturnChargesBySeller = async () => {
  const returns: any[] = await Return.find()
    .populate("order", "orderNumber")
    .populate("orderItem", "productName seller")
    .sort({ createdAt: -1 })
    .lean();
  const charges = await getReturnCharges(returns);

  const returnsBySeller = new Map<string, any[]>();
  for (const ret of returns) {
    const sellerId = idOf(ret.orderItem?.seller);
    if (!sellerId) continue;
    returnsBySeller.set(sellerId, [...(returnsBySeller.get(sellerId) || []), ret]);
  }

  const sellers: any[] = await Seller.find({
    $or: [{ _id: { $in: [...returnsBySeller.keys()] } }, { balance: { $lt: 0 } }],
  })
    .select("storeName sellerName balance")
    .lean();

  return sellers
    .map((seller) => {
      const rows = (returnsBySeller.get(idOf(seller)) || []).map((ret) => ({
        returnId: ret._id,
        orderNumber: ret.order ? getOrderNumber(ret.order) : "",
        productName: ret.orderItem?.productName || "Unknown Product",
        reason: ret.reason,
        status: ret.status,
        requestedAt: ret.createdAt,
        charges: charges.get(idOf(ret))!,
      }));
      const sum = (pick: (c: ReturnCharges) => number) => round(rows.reduce((total, row) => total + pick(row.charges), 0));
      const balance = round(seller.balance || 0);
      return {
        sellerId: seller._id,
        storeName: seller.storeName || seller.sellerName,
        balance,
        owes: Math.max(0, -balance),
        pickupFeesDeducted: sum((c) => (c.pickupFeeStatus === "deducted" ? c.pickupFee : 0)),
        salesTakenBack: sum((c) => (c.saleStatus === "deducted" ? c.saleAmount : 0)),
        upcoming: sum((c) => c.upcoming),
        returns: rows,
      };
    })
    .sort((a, b) => b.owes - a.owes || b.upcoming - a.upcoming || b.returns.length - a.returns.length);
};

const describe = (kind: "pickupFee" | "sale", productName: string, reason?: string) =>
  (kind === "pickupFee"
    ? `Paid to the rider for collecting ${productName} from the customer and bringing it back to you.`
    : `The customer returned ${productName} and is refunded, so the money of this sale is taken back.`) +
  (reason ? ` Return reason: ${reason}.` : "");

/** Why each return deduction in a seller's wallet history was made, by transaction id */
export const explainReturnDebits = async (transactions: any[]): Promise<Map<string, string>> => {
  const notes = new Map<string, string>();
  const debits = transactions.filter((tx) => tx.type === "Debit" && tx.referenceType === "Return" && tx.referenceId);
  if (!debits.length) return notes;

  const refs = debits.map((tx) => tx.referenceId);
  const commissions: any[] = await Commission.find({ _id: { $in: refs } }).select("orderItem").lean();
  const itemByCommission = new Map(commissions.map((c) => [idOf(c), idOf(c.orderItem)]));
  const returns: any[] = await Return.find({
    $or: [{ _id: { $in: refs } }, { orderItem: { $in: commissions.map((c) => c.orderItem) }, status: "Completed" }],
  })
    .populate("orderItem", "productName")
    .lean();
  const byId = new Map(returns.map((ret) => [idOf(ret), ret]));
  const byItem = new Map(returns.map((ret) => [idOf(ret.orderItem), ret]));

  for (const tx of debits) {
    const itemId = itemByCommission.get(String(tx.referenceId));
    const ret = itemId ? byItem.get(itemId) : byId.get(String(tx.referenceId));
    if (ret) notes.set(idOf(tx), describe(itemId ? "sale" : "pickupFee", ret.orderItem?.productName || "the product", ret.reason));
  }
  return notes;
};

/** Tell the seller what was taken from their wallet for a return, and why. Never throws. */
export const notifySellerOfReturnDebit = async (debit: {
  sellerId: string;
  kind: "pickupFee" | "sale";
  amount: number;
  orderNumber: string;
  productName?: string;
  reason?: string;
}) => {
  const amount = `₹${debit.amount.toFixed(2)}`;
  await sendNotification(
    "Seller",
    debit.sellerId,
    debit.kind === "pickupFee" ? `${amount} return pickup fee deducted` : `${amount} deducted for a returned product`,
    `Order #${debit.orderNumber}: ${describe(debit.kind, debit.productName || "the product", debit.reason)}`,
    { type: "Payment", priority: "High", link: "/seller/wallet" }
  ).catch((error) => console.error("Failed to notify seller of return deduction:", error));
};
