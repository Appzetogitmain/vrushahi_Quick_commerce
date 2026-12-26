// @ts-nocheck
import Customer from "../models/Customer";
import Category from "../models/Category";
import SubCategory from "../models/SubCategory";
import Product from "../models/Product";
import Order from "../models/Order";
import { getOrderNumber } from "../utils/orderNumber";
import { getIndiaDay, getIndiaToday } from "./riderEarningsService";
import {
  countOrdersByDate,
  getNetSales,
  getOrderCounts,
  getSellerSales,
  INDIA_TIMEZONE,
  orderTotalStages,
  paidOrderStages,
} from "./orderStatsService";
// import OrderItem from "../models/OrderItem";
// import Seller from "../models/Seller";

// Stock is kept per variant, so a product counts as soon as any of its variants is
// sold out / low. Only products without variants use the product's own stock.
// The admin product list filters by the same rules.
const NO_VARIANTS = { "variations.0": { $exists: false } };
const SOLD_OUT = {
  $or: [
    { variations: { $elemMatch: { $or: [{ stock: { $lte: 0 } }, { stock: null }, { status: "Sold out" as const }] } } },
    { ...NO_VARIANTS, stock: { $lte: 0 } },
  ],
};
const LOW_STOCK = {
  $or: [
    { variations: { $elemMatch: { stock: { $gt: 0, $lte: 10 }, status: { $ne: "Sold out" as const } } } },
    { ...NO_VARIANTS, stock: { $gt: 0, $lte: 10 } },
  ],
};

export interface DashboardStats {
  totalUser: number;
  totalCategory: number;
  totalSubcategory: number;
  totalProduct: number;
  totalOrders: number;
  completedOrders: number;
  pendingOrders: number;
  cancelledOrders: number;
  soldOutProducts: number;
  lowStockProducts: number;
  totalRevenue: number;
  avgCompletedOrderValue: number;
}

export interface SalesData {
  date: string;
  value: number;
}

export interface TopSeller {
  sellerId: string;
  sellerName: string;
  storeName: string;
  totalRevenue: number;
  totalOrders: number;
}

/**
 * Get dashboard statistics
 */
export const getDashboardStats = async (): Promise<DashboardStats> => {
  try {
    const [
      totalUser,
      totalCategory,
      totalSubcategory,
      totalProduct,
      orderCounts,
      soldOutProducts,
      lowStockProducts,
      totalRevenue,
      completedTotals,
    ] = await Promise.all([
      Customer.countDocuments({ status: "Active" }).catch(() => 0),
      Category.countDocuments({ parentId: null }).catch(() => 0),
      Promise.all([
        Category.countDocuments({ parentId: { $ne: null } }).catch(() => 0),
        SubCategory.countDocuments().catch(() => 0)
      ]).then(([newCount, oldCount]) => newCount + oldCount).catch(() => 0),
      Product.countDocuments({ status: "Active" }).catch(() => 0),
      getOrderCounts().catch(() => ({ total: 0, completed: 0, pending: 0, cancelled: 0 })),
      Product.countDocuments({ status: "Active", ...SOLD_OUT }).catch(() => 0),
      Product.countDocuments({ status: "Active", ...LOW_STOCK }).catch(() => 0),
      getNetSales().catch(() => 0),
      Order.aggregate([
        ...paidOrderStages({ status: { $in: ["Delivered", "Returned"] } }),
        ...orderTotalStages(null),
      ]).catch(() => []),
    ]);

    const completed = completedTotals[0];
    const avgCompletedOrderValue = completed ? completed.totalSpent / completed.totalOrders : 0;

    return {
      totalUser: totalUser || 0,
      totalCategory: totalCategory || 0,
      totalSubcategory: totalSubcategory || 0,
      totalProduct: totalProduct || 0,
      totalOrders: orderCounts.total,
      completedOrders: orderCounts.completed,
      pendingOrders: orderCounts.pending,
      cancelledOrders: orderCounts.cancelled,
      soldOutProducts: soldOutProducts || 0,
      lowStockProducts: lowStockProducts || 0,
      totalRevenue: totalRevenue || 0,
      avgCompletedOrderValue: Math.round((avgCompletedOrderValue || 0) * 100) / 100,
    };
  } catch (error) {
    console.error("Error fetching dashboard stats:", error);
    // Return default values on error
    return {
      totalUser: 0,
      totalCategory: 0,
      totalSubcategory: 0,
      totalProduct: 0,
      totalOrders: 0,
      completedOrders: 0,
      pendingOrders: 0,
      cancelledOrders: 0,
      soldOutProducts: 0,
      lowStockProducts: 0,
      totalRevenue: 0,
      avgCompletedOrderValue: 0,
    };
  }
};

/**
 * Get sales analytics data for charts
 */
export const getSalesAnalytics = async (
  period: "day" | "week" | "month" | "year" = "month"
): Promise<{ thisPeriod: SalesData[]; lastPeriod: SalesData[] }> => {
  try {
    const now = new Date();
  let startDate: Date;
  let lastPeriodStart: Date;
  let groupFormat: string;
  // let dateFormat: string;

  switch (period) {
    case "day":
      startDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 7
      );
      lastPeriodStart = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() - 14
      );
      groupFormat = "%Y-%m-%d";
      // dateFormat = "DD-MMM";
      break;
    case "week":
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      lastPeriodStart = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      groupFormat = "%Y-%U";
      // dateFormat = "Week %U";
      break;
    case "month":
      startDate = new Date(now.getFullYear(), now.getMonth() - 11, 1);
      lastPeriodStart = new Date(now.getFullYear() - 1, now.getMonth(), 1);
      groupFormat = "%Y-%m";
      // dateFormat = "%B";
      break;
    case "year":
      startDate = new Date(now.getFullYear() - 4, 0, 1);
      lastPeriodStart = new Date(now.getFullYear() - 9, 0, 1);
      groupFormat = "%Y";
      // dateFormat = "%Y";
      break;
  }

  // Money received minus refunds, by the day the order was placed
  const getSales = (orderDate: any) =>
    Order.aggregate([
      ...paidOrderStages({ orderDate }),
      {
        $group: {
          _id: { $dateToString: { format: groupFormat, date: "$orderDate", timezone: INDIA_TIMEZONE } },
          total: { $sum: "$netPaid" },
        },
      },
      { $sort: { _id: 1 } },
    ]).catch(() => []);

  const [thisPeriodData, lastPeriodData] = await Promise.all([
    getSales({ $gte: startDate }),
    getSales({ $gte: lastPeriodStart, $lt: startDate }),
  ]);

  const thisPeriod = (thisPeriodData || []).map((item) => ({
    date: item._id || "",
    value: item.total || 0,
  }));

  const lastPeriod = (lastPeriodData || []).map((item) => ({
    date: item._id || "",
    value: item.total || 0,
  }));

    return { thisPeriod, lastPeriod };
  } catch (error) {
    console.error("Error fetching sales analytics:", error);
    return { thisPeriod: [], lastPeriod: [] };
  }
};

/**
 * Get order analytics (order counts by period)
 */
export const getOrderAnalytics = async (
  period: "day" | "month" = "month"
): Promise<{ thisPeriod: SalesData[]; lastPeriod: SalesData[] }> => {
  try {
    const [year, month] = getIndiaDay().split("-").map(Number); // month is 1-12
    const pad = (n: number) => String(n).padStart(2, "0");

    if (period === "day") {
      // Daily data for the current and the previous month
      const shortNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      const [lastYear, lastMonth] = month === 1 ? [year - 1, 12] : [year, month - 1];
      const counts = await countOrdersByDate("%Y-%m-%d", {
        orderDate: { $gte: new Date(`${lastYear}-${pad(lastMonth)}-01T00:00:00+05:30`) },
      });
      const daysOf = (y: number, m: number): SalesData[] =>
        Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => ({
          date: `${pad(i + 1)}-${shortNames[m - 1]}`,
          value: counts.get(`${y}-${pad(m)}-${pad(i + 1)}`) || 0,
        }));
      return { thisPeriod: daysOf(year, month), lastPeriod: daysOf(lastYear, lastMonth) };
    }

    // Monthly data for the current and the previous year
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const counts = await countOrdersByDate("%Y-%m", {
      orderDate: { $gte: new Date(`${year - 1}-01-01T00:00:00+05:30`) },
    });
    const monthsOf = (y: number): SalesData[] =>
      monthNames.map((name, i) => ({ date: name, value: counts.get(`${y}-${pad(i + 1)}`) || 0 }));
    return { thisPeriod: monthsOf(year), lastPeriod: monthsOf(year - 1) };
  } catch (error) {
    console.error("Error fetching order analytics:", error);
    return { thisPeriod: [], lastPeriod: [] };
  }
};

/**
 * Get today's sales total and comparison with last week same day
 */
export const getTodaySales = async (): Promise<{ salesToday: number; salesLastWeekSameDay: number }> => {
  try {
    const { start, end } = getIndiaToday();
    const weekEarlier = (date: Date) => new Date(date.getTime() - 7 * 24 * 60 * 60 * 1000);

    // Money received minus refunds, for orders placed on that day
    const [salesToday, salesLastWeekSameDay] = await Promise.all([
      getNetSales({ orderDate: { $gte: start, $lte: end } }),
      getNetSales({ orderDate: { $gte: weekEarlier(start), $lte: weekEarlier(end) } }),
    ]);
    return { salesToday, salesLastWeekSameDay };
  } catch (error) {
    console.error("Error fetching today's sales:", error);
    return {
      salesToday: 0,
      salesLastWeekSameDay: 0
    };
  }
};

/**
 * Get top sellers by revenue
 */
export const getTopSellers = async (
  limit: number = 10
): Promise<TopSeller[]> => {
  try {
    return await getSellerSales(limit);
  } catch (error) {
    console.error("Error fetching top sellers:", error);
    return [];
  }
};

/**
 * Get recent orders
 */
export const getRecentOrders = async (limit: number = 10) => {
  try {
    const orders = await Order.find({ isParent: { $ne: true } })
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile")
      .sort({ orderDate: -1 })
      .limit(limit)
      .lean();

    return orders.map((order: any) => ({
      id: order._id.toString(),
      orderNumber: getOrderNumber(order),
      customerName: order.customerName || (order.customer?.name || "Unknown"),
      orderDate: order.orderDate || order.createdAt,
      status: order.status || "Received",
      amount: order.total || 0,
      deliveryBoy: order.deliveryBoy
        ? {
          name: (order.deliveryBoy as any).name || "Unknown",
          mobile: (order.deliveryBoy as any).mobile || "",
        }
        : null,
    }));
  } catch (error) {
    console.error("Error fetching recent orders:", error);
    return [];
  }
};

/**
 * Get sales by location
 */
export const getSalesByLocation = async () => {
  try {
    const salesByLocation = await Order.aggregate([
      ...paidOrderStages(),
      {
        $group: {
          _id: "$deliveryAddress.city",
          amount: { $sum: "$netPaid" },
        },
      },
      {
        $sort: { amount: -1 },
      },
      {
        $project: {
          location: { $ifNull: ["$_id", "Unknown"] },
          amount: { $round: ["$amount", 2] },
        },
      },
    ]);

    return salesByLocation || [];
  } catch (error) {
    console.error("Error fetching sales by location:", error);
    return [];
  }
};
