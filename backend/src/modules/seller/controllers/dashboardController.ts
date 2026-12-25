// @ts-nocheck
import { Request, Response } from "express";
import Order from "../../../models/Order";
import Product from "../../../models/Product";
// import Category from "../../../models/Category";
// import Category from "../../../models/Category";
import OrderItem from "../../../models/OrderItem";
import { asyncHandler } from "../../../utils/asyncHandler";
import mongoose from "mongoose";
import { getOrderNumber } from "../../../utils/orderNumber";
import { countOrdersByDate, getOrderCounts } from "../../../services/orderStatsService";
import { getIndiaDay } from "../../../services/riderEarningsService";

/**
 * Get seller's dashboard statistics
 */
export const getDashboardStats = asyncHandler(
    async (req: Request, res: Response) => {
        const sellerId = new mongoose.Types.ObjectId((req as any).user.userId);

        // Find orders associated with this seller
        // Since Order model doesn't have sellerId, we find orders via OrderItem
        const sellerOrderItems = await OrderItem.find({ seller: sellerId }).select('order');
        const sellerOrderIds = [...new Set(sellerOrderItems.map(item => item.order.toString()))];

        const isSellerOrder = { _id: { $in: sellerOrderIds.map(id => new mongoose.Types.ObjectId(id)) } };

        // 1. KPI Metrics
        const [
            orderCounts,
            allOrders,
            totalProduct,
            totalCategoryCount,
            totalSubcategoryCount,
            totalCustomerCount,
        ] = await Promise.all([
            getOrderCounts(isSellerOrder),
            Order.countDocuments({ _id: { $in: sellerOrderIds } }),
            Product.countDocuments({ seller: sellerId }), // Note: Product model uses 'seller' (ref) or 'sellerId'? Checking schema... Product.ts usually uses 'seller' as ref. Checking prev file... Product.countDocuments({ sellerId }) was used. Let's verify Product model.
            Product.distinct("category", { seller: sellerId }).then(ids => ids.length),
            Product.distinct("subcategory", { seller: sellerId }).then(ids => ids.length),
            Order.distinct("customer", { _id: { $in: sellerOrderIds } }).then(ids => ids.length),
        ]);

        // 2. Alert Metrics (Low Stock < 5)
        // Stock is kept per variant, so a product counts as soon as any of its variants
        // is sold out / low. One product can be in both counts through different variants.
        const products = await Product.find({ seller: sellerId }).select("stock variations.stock").lean();
        let soldOutProducts = 0;
        let lowStockProducts = 0;

        products.forEach(product => {
            const stocks = (product.variations?.length ? product.variations : [product])
                .map(item => Number(item.stock) || 0);

            if (stocks.some(stock => stock <= 0)) soldOutProducts++;
            if (stocks.some(stock => stock > 0 && stock < 5)) lowStockProducts++;
        });

        const { page = "1", limit = "10" } = req.query;
        const pageNum = parseInt(page as string);
        const limitNum = parseInt(limit as string);
        const skip = (pageNum - 1) * limitNum;

        // 3. New Orders Table (Paginated)
        const newOrders = await Order.find({ _id: { $in: sellerOrderIds } })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum);

        const formattedNewOrders = newOrders.map(order => ({
            id: order._id.toString(),
            orderNumber: getOrderNumber(order),
            orderDate: new Date(order.orderDate).toLocaleDateString('en-GB'),
            status: order.status === 'Out for Delivery' ? 'Out For Delivery' : order.status,
            amount: order.total,
        }));

        const totalNewOrders = allOrders; // the table also lists cancelled and unpaid orders

        // 4. Chart data: orders per month of this year and per day of this month
        const [currentYear, currentMonth] = getIndiaDay().split("-");
        const daysInMonth = new Date(Number(currentYear), Number(currentMonth), 0).getDate();
        const ordersByDay = await countOrdersByDate("%Y-%m-%d", {
            ...isSellerOrder,
            orderDate: { $gte: new Date(`${currentYear}-01-01T00:00:00+05:30`) },
        });

        const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const yearlyOrderData = months.map((date) => ({ date, value: 0 }));
        ordersByDay.forEach((count, day) => {
            yearlyOrderData[Number(day.slice(5, 7)) - 1].value += count;
        });

        const dailyOrderData = Array.from({ length: daysInMonth }, (_, i) => ({
            date: String(i + 1),
            value: ordersByDay.get(`${currentYear}-${currentMonth}-${String(i + 1).padStart(2, "0")}`) || 0,
        }));

        return res.status(200).json({
            success: true,
            message: "Dashboard stats fetched successfully",
            data: {
                stats: {
                    totalUser: totalCustomerCount,
                    totalCategory: totalCategoryCount,
                    totalSubcategory: totalSubcategoryCount,
                    totalProduct,
                    totalOrders: orderCounts.total,
                    completedOrders: orderCounts.completed,
                    pendingOrders: orderCounts.pending,
                    cancelledOrders: orderCounts.cancelled,
                    soldOutProducts,
                    lowStockProducts,
                    yearlyOrderData,
                    dailyOrderData
                },
                newOrders: formattedNewOrders,
                pagination: {
                    page: pageNum,
                    limit: limitNum,
                    total: totalNewOrders,
                    pages: Math.ceil(totalNewOrders / limitNum)
                }
            }
        });
    }
);
