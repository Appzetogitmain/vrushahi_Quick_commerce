import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import PlatformRefund from "../models/PlatformRefund";
import Return from "../models/Return";

/*
 * One definition of order counts and money for the customer, seller and admin screens.
 *
 * An order from several stores is saved as a main order plus one order per store. Payment,
 * cancellation and refunds are recorded on the store orders, so the figures are read from
 * those and grouped by their main order: however many stores, it is one order.
 */

const CANCELLED = ["Cancelled", "Rejected", "Failed"];
const DONE = ["Delivered", "Returned"];
/** "Refunded" may be a partial refund; the refunds themselves are subtracted separately */
const PAID_STATUSES = ["Paid", "Refunded"];

export const INDIA_TIMEZONE = "Asia/Kolkata";

const MAIN_ORDER = { $ifNull: ["$parentOrder", "$_id"] };
const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Not cancelled, and the money was received. Cash is received on delivery. */
const PAID_ORDER = {
  isParent: { $ne: true },
  status: { $nin: CANCELLED },
  $or: [{ paymentStatus: { $in: PAID_STATUSES } }, { paymentMethod: "COD", status: { $in: DONE } }],
};

/** Really placed: cash on delivery, or online and paid. Leaves out abandoned online payments. */
const PLACED_ORDER = {
  isParent: { $ne: true },
  $or: [{ paymentMethod: "COD" }, { paymentStatus: { $in: PAID_STATUSES } }],
};

/** Refund of a completed return; older returns have no amount saved */
const RETURN_AMOUNT = {
  $ifNull: ["$refundAmount", { $multiply: [{ $ifNull: ["$quantity", 1] }, { $ifNull: ["$item.unitPrice", 0] }] }],
};

const completedReturns = (localField: string, foreignField: string, as: string) => ({
  $lookup: {
    from: Return.collection.name,
    localField,
    foreignField,
    pipeline: [
      { $match: { status: "Completed" } },
      { $lookup: { from: OrderItem.collection.name, localField: "orderItem", foreignField: "_id", as: "item" } },
      { $set: { item: { $first: "$item" } } },
      { $group: { _id: null, total: { $sum: RETURN_AMOUNT } } },
    ],
    as,
  },
});

/**
 * The paid orders matching `match`, with `netPaid` (paid minus successful refunds) and
 * `mainOrder`. One refund can be on record in up to three places (the refund ledger, the return
 * and the order), and the older ones only in some, so the largest total is used, not the sum.
 */
export const paidOrderStages = (match: any = {}): any[] => [
  { $match: { $and: [PAID_ORDER, match] } },
  {
    $lookup: {
      from: PlatformRefund.collection.name,
      localField: "_id",
      foreignField: "order",
      pipeline: [{ $group: { _id: null, total: { $sum: "$amount" } } }],
      as: "ledgerRefunds",
    },
  },
  completedReturns("_id", "order", "returnRefunds"),
  {
    $set: {
      mainOrder: MAIN_ORDER,
      refunded: {
        $max: [
          0,
          { $first: "$ledgerRefunds.total" },
          { $first: "$returnRefunds.total" },
          { $cond: [{ $eq: ["$adminRefundStatus", "Refunded"] }, { $ifNull: ["$adminRefundAmount", "$total"] }, 0] },
        ],
      },
    },
  },
  { $set: { netPaid: { $max: [0, { $subtract: [{ $ifNull: ["$total", 0] }, "$refunded"] }] } } },
];

/** Orders and money of paid orders, per main order first so that each one counts once */
export const orderTotalStages = (groupBy: any): any[] => [
  { $group: { _id: { main: "$mainOrder", by: groupBy }, netPaid: { $sum: "$netPaid" } } },
  { $group: { _id: "$_id.by", totalOrders: { $sum: 1 }, totalSpent: { $sum: "$netPaid" } } },
  { $set: { totalSpent: { $round: ["$totalSpent", 2] } } },
];

/** Total orders and total spent per customer id, for the orders matching `match` */
export const getCustomerOrderStats = async (match: any) => {
  const rows = await Order.aggregate([...paidOrderStages(match), ...orderTotalStages("$customer")]);
  return new Map<string, { totalOrders: number; totalSpent: number }>(
    rows.map((row) => [String(row._id), { totalOrders: row.totalOrders, totalSpent: row.totalSpent }])
  );
};

export const getStatsOfCustomer = async (customerId: any) => {
  const stats = await getCustomerOrderStats({ customer: customerId });
  return stats.get(String(customerId)) || { totalOrders: 0, totalSpent: 0 };
};

/** Money received minus refunds */
export const getNetSales = async (match: any = {}): Promise<number> => {
  const [row] = await Order.aggregate([
    ...paidOrderStages(match),
    { $group: { _id: null, total: { $sum: "$netPaid" } } },
  ]);
  return round(row?.total || 0);
};

/**
 * Placed orders by stage. An order is cancelled when all of its stores cancelled, and completed
 * when every store that did not cancel has delivered. total = completed + pending.
 */
export const getOrderCounts = async (match: any = {}) => {
  const [row] = await Order.aggregate([
    { $match: { $and: [PLACED_ORDER, match] } },
    {
      $group: {
        _id: MAIN_ORDER,
        active: { $sum: { $cond: [{ $in: ["$status", CANCELLED] }, 0, 1] } },
        open: { $sum: { $cond: [{ $in: ["$status", [...CANCELLED, ...DONE]] }, 0, 1] } },
      },
    },
    {
      $group: {
        _id: null,
        cancelled: { $sum: { $cond: [{ $eq: ["$active", 0] }, 1, 0] } },
        pending: { $sum: { $cond: [{ $gt: ["$open", 0] }, 1, 0] } },
        total: { $sum: { $cond: [{ $gt: ["$active", 0] }, 1, 0] } },
      },
    },
  ]);
  const { total = 0, pending = 0, cancelled = 0 } = row || {};
  return { total, pending, cancelled, completed: total - pending };
};

/** Placed orders that were not cancelled, per day or month in India ("%Y-%m-%d", "%Y-%m") */
export const countOrdersByDate = async (format: string, match: any = {}) => {
  const rows = await Order.aggregate([
    { $match: { $and: [PLACED_ORDER, { status: { $nin: CANCELLED } }, match] } },
    { $group: { _id: MAIN_ORDER, orderDate: { $min: "$orderDate" } } },
    {
      $group: {
        _id: { $dateToString: { format, date: "$orderDate", timezone: INDIA_TIMEZONE } },
        count: { $sum: 1 },
      },
    },
  ]);
  return new Map<string, number>(rows.map((row) => [row._id, row.count]));
};

/** Sellers with the most sales of delivered items, without returned ones and delivery fees */
export const getSellerSales = async (limit: number) =>
  Order.aggregate([
    { $match: { $and: [PAID_ORDER, { status: { $in: DONE } }] } },
    { $lookup: { from: OrderItem.collection.name, localField: "_id", foreignField: "order", as: "item" } },
    { $unwind: "$item" },
    { $match: { "item.status": { $ne: "Cancelled" } } },
    completedReturns("item._id", "orderItem", "returnRefunds"),
    {
      $group: {
        _id: { seller: "$item.seller", main: MAIN_ORDER },
        revenue: {
          $sum: {
            $max: [0, { $subtract: ["$item.total", { $ifNull: [{ $first: "$returnRefunds.total" }, 0] }] }],
          },
        },
      },
    },
    { $group: { _id: "$_id.seller", totalRevenue: { $sum: "$revenue" }, totalOrders: { $sum: 1 } } },
    { $sort: { totalRevenue: -1, _id: 1 } },
    { $limit: limit },
    { $lookup: { from: "sellers", localField: "_id", foreignField: "_id", as: "seller" } },
    { $unwind: "$seller" },
    {
      $project: {
        sellerId: { $toString: "$_id" },
        sellerName: "$seller.sellerName",
        storeName: "$seller.storeName",
        totalRevenue: { $round: ["$totalRevenue", 2] },
        totalOrders: 1,
      },
    },
  ]);
