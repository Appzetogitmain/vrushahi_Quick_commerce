import Commission from "../models/Commission";
import Order from "../models/Order";
import OrderItem from "../models/OrderItem";
import Seller from "../models/Seller";
import Delivery from "../models/Delivery";
import AppSettings from "../models/AppSettings";
import { creditWallet, debitWallet } from "./walletManagementService";
import mongoose from "mongoose";
import Category from "../models/Category";
import Product from "../models/Product";
import WalletTransaction from "../models/WalletTransaction";
import PlatformWallet from "../models/PlatformWallet";
import { getOrderNumber } from "../utils/orderNumber";
import { getOwnGstin } from "../utils/gst";

// Used only when the admin has never saved a global rate (the billing page shows the same value)
const DEFAULT_GLOBAL_COMMISSION = 10;

const CANCELLED_STATUSES = ["Cancelled", "Rejected", "Failed"];

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Commission is charged on the item price without GST: the GST is nobody's income */
const getItemCommission = (item: any, rate: number) => {
    const taxableAmount = round(item.total - (item.taxAmount || 0));
    return { taxableAmount, commissionAmount: round((taxableAmount * rate) / 100) };
};

const getGlobalCommission = async () => {
    const settings = await AppSettings.findOne();
    return {
        rate: settings?.defaultCommission ?? DEFAULT_GLOBAL_COMMISSION,
        sourceType: "GLOBAL",
        sourceId: settings?._id?.toString() || null,
        sourceLabel: "Global Default"
    };
};

/**
 * Get the effective commission rate for a product/item. The first rate that is set wins:
 * active subscription (0%) -> sub-subcategory -> subcategory -> category -> seller -> global
 */
export const getOrderItemCommissionRate = async (
    productId: string,
    sellerId?: string
): Promise<{
    rate: number;
    sourceType: string;
    sourceId: string | null;
    sourceLabel: string;
}> => {
    try {
        const product = await Product.findById(productId);
        const finalSellerId = sellerId || product?.seller?.toString();
        const seller = finalSellerId ? await Seller.findById(finalSellerId) : null;

        // An active subscription means zero commission, whatever the category rate is
        if (seller && seller.businessModel === 'Subscription' && seller.subscriptionStatus === 'Active') {
            return {
                rate: 0,
                sourceType: "SUBSCRIPTION",
                sourceId: seller._id.toString(),
                sourceLabel: `Subscription Plan — 0% Commission (Active)`
            };
        }

        // All levels live in the Category collection. Rates on old SubCategory records are
        // not used: the admin panel can no longer show or change them.
        const levels = [
            { id: product?.subSubCategory, sourceType: "SUBSUBCATEGORY", label: "Sub-SubCategory" },
            { id: product?.subcategory, sourceType: "SUBCATEGORY", label: "SubCategory" },
            { id: product?.category, sourceType: "CATEGORY", label: "Category" },
        ];
        for (const level of levels) {
            if (!level.id) continue;
            const category = await Category.findById(level.id);
            if (category && category.commissionRate !== undefined && category.commissionRate !== null) {
                return {
                    rate: category.commissionRate,
                    sourceType: level.sourceType,
                    sourceId: category._id.toString(),
                    sourceLabel: `${level.label}: ${category.name}`
                };
            }
        }

        // A seller rate of 0 means "not set": the global rate applies
        if (seller && seller.commission > 0) {
            return {
                rate: seller.commission,
                sourceType: "SELLER",
                sourceId: seller._id.toString(),
                sourceLabel: `Seller Override: ${seller.storeName || seller.sellerName}`
            };
        }

        return await getGlobalCommission();
    } catch (error) {
        console.error("Error calculating commission rate:", error);
        return getGlobalCommission();
    }
};

/**
 * Get commission rate for a seller
 */
export const getSellerCommissionRate = async (
    sellerId: string,
): Promise<number> => {
    try {
        const seller = await Seller.findById(sellerId);
        if (!seller) {
            throw new Error("Seller not found");
        }

        // Use individual rate if set, otherwise use global default
        if (seller.commission !== undefined && seller.commission !== null) {
            return seller.commission;
        }

        const settings = await AppSettings.findOne();
        return settings && settings.defaultCommission !== undefined
            ? settings.defaultCommission
            : 20;
    } catch (error) {
        console.error("Error getting seller commission rate:", error);
        return 20; // Default fallback
    }
};

/**
 * Get commission rate for a delivery boy
 */
export const getDeliveryBoyCommissionRate = async (
    deliveryBoyId: string,
): Promise<number> => {
    try {
        const deliveryBoy = await Delivery.findById(deliveryBoyId);
        if (!deliveryBoy) {
            throw new Error("Delivery boy not found");
        }

        // Use individual rate if set, otherwise use global default
        if (
            deliveryBoy.commissionRate !== undefined &&
            deliveryBoy.commissionRate !== null
        ) {
            return deliveryBoy.commissionRate;
        }

        return 5; // Default 5%
    } catch (error) {
        console.error("Error getting delivery boy commission rate:", error);
        return 5; // Default fallback
    }
};

/**
 * Calculate earning for a specific delivery boy for an order
 */
export const calculateDeliveryBoyEarning = async (
    order: any
): Promise<{ amount: number; basePay: number; rate: number; usedDistanceBased: boolean }> => {
    try {
        let basePay = 0;
        let commissionAmount = 0;
        let commissionRate = 0;
        let usedDistanceBased = false;

        const settings = await AppSettings.getSettings();
        const config = settings.deliveryConfig;

        // Strictly use distance-based calculation if configured
        if (config) {
            basePay = config.deliveryBoyBasePay || 0;
            const kmRate = config.deliveryBoyKmRate || 0;
            const distance = order.deliveryDistanceKm || 0;

            commissionAmount = basePay + (distance * kmRate);
            commissionRate = kmRate;
            usedDistanceBased = true;
        } else {
            // Absolute fallback if no config exists at all (should not happen with getSettings defaults)
            commissionAmount = 20; // Minimal fixed amount
            commissionRate = 0;
            usedDistanceBased = false;
        }

        return {
            amount: Math.round(commissionAmount * 100) / 100,
            basePay,
            rate: commissionRate,
            usedDistanceBased
        };
    } catch (error) {
        console.error("Error calculating delivery boy earning:", error);
        return { amount: 20, basePay: 20, rate: 0, usedDistanceBased: false };
    }
};

/**
 * Calculate commissions for an order
 */
export const calculateOrderCommissions = async (orderId: string) => {
    try {
        const order = await (Order as any).findById(orderId).populate("items");
        if (!order) {
            throw new Error("Order not found");
        }

        const commissions: {
            seller?: {
                sellerId: string;
                amount: number;
                rate: number;
                orderAmount: number;
            }[];
            deliveryBoy?: {
                deliveryBoyId: string;
                amount: number;
                rate: number;
                orderAmount: number;
            };
        } = {};

        // Calculate seller commissions (per item/seller)
        const sellerCommissions = new Map<
            string,
            { amount: number; rate: number; orderAmount: number }
        >();

        for (const itemId of order.items) {
            const orderItem = await (OrderItem as any).findById(itemId);
            if (!orderItem) continue;

            const sellerId = orderItem.seller.toString();
            const itemTotal = orderItem.total;

            // Get commission rate for this item
            const commissionInfo = await getOrderItemCommissionRate(orderItem.product.toString(), sellerId);
            const commissionRate = commissionInfo.rate;
            const { commissionAmount } = getItemCommission(orderItem, commissionRate);

            if (sellerCommissions.has(sellerId)) {
                const existing = sellerCommissions.get(sellerId)!;
                existing.amount += commissionAmount;
                existing.orderAmount += itemTotal;
            } else {
                sellerCommissions.set(sellerId, {
                    amount: commissionAmount,
                    rate: commissionRate,
                    orderAmount: itemTotal,
                });
            }
        }

        // Convert to array
        commissions.seller = Array.from(sellerCommissions.entries()).map(
            ([sellerId, data]) => ({
                sellerId,
                ...data,
            }),
        );

        // Calculate delivery boy commission (on order subtotal OR distance based)
        if (order.deliveryBoy) {
            const deliveryBoyId = order.deliveryBoy.toString();
            const { amount: commissionAmount, rate: commissionRate, usedDistanceBased } = await calculateDeliveryBoyEarning(order);

            commissions.deliveryBoy = {
                deliveryBoyId,
                amount: Math.round(commissionAmount * 100) / 100, // Round to 2 decimals
                rate: commissionRate,
                orderAmount: usedDistanceBased
                    ? order.deliveryDistanceKm || 0
                    : order.subtotal,
            };
        }

        return {
            success: true,
            data: commissions,
        };
    } catch (error: any) {
        console.error("Error calculating order commissions:", error);
        return {
            success: false,
            message: error.message || "Failed to calculate commissions",
        };
    }
};

/**
 * Create Pending Commissions (called on Order Payment)
 */
export const createPendingCommissions = async (orderId: string) => {
    try {
        const order = await (Order as any).findById(orderId).populate("items");
        if (!order) throw new Error("Order not found");

        // Cancelled right after payment: the customer is refunded, so the seller earns nothing
        if (CANCELLED_STATUSES.includes(order.status)) return;

        // Check if commissions already exist
        const existingCommissions = await Commission.find({ order: orderId });
        if (existingCommissions.length > 0) {
            console.log(`Commissions already exist for order ${orderId}`);
            return;
        }

        const items = order.items;

        for (const itemId of items) {
            const item = await (OrderItem as any).findById(itemId);
            if (!item) continue;

            const seller = await Seller.findById(item.seller);
            if (!seller) continue;

            // ✅ Subscription check: if seller has active subscription, 0% commission
            const isSubscriptionSeller = seller.businessModel === 'Subscription' && seller.subscriptionStatus === 'Active';

            const commissionInfo = await getOrderItemCommissionRate(
                item.product.toString(),
                item.seller.toString()
            );
            const commissionRate = commissionInfo.rate; // Will be 0 for subscription sellers
            const { taxableAmount, commissionAmount } = getItemCommission(item, commissionRate);
            const netEarning = item.total - commissionAmount; // Full amount for subscription sellers

            console.log(
                `[Commission] Item: ${item.product}, Seller Model: ${seller.businessModel}, Rate: ${commissionRate}%, Amount: ${commissionAmount}, Net: ${netEarning}`,
            );

            // For subscription sellers — only create a record if commission rate > 0
            // If 0%, we still record it for audit but with 0 commission
            const isCOD = order.paymentMethod === "COD";

            const commission = await Commission.create({
                order: item.order,
                orderItem: item._id,
                seller: item.seller,
                type: "SELLER",
                orderAmount: item.total,
                taxableAmount,
                commissionRate,
                commissionAmount,
                status: isCOD ? "Pending" : "Paid",
                paidAt: isCOD ? null : new Date(),
                releaseStatus: "Locked",
                paymentType: order.paymentMethod,
                commissionSourceType: commissionInfo.sourceType,
                commissionSourceId: commissionInfo.sourceId ? new mongoose.Types.ObjectId(commissionInfo.sourceId) : undefined,
                commissionSourceLabel: commissionInfo.sourceLabel,
            });

            // Credit Wallet Immediately only for non-COD
            if (!isCOD && seller) {
                const walletLabel = isSubscriptionSeller
                    ? `Sale proceeds from Order #${order.orderNumber} (Subscription — 0% Commission)`
                    : `Sale proceeds from Order #${order.orderNumber}`;

                await creditWallet(
                    seller._id.toString(),
                    "SELLER",
                    netEarning,
                    walletLabel,
                    item.order.toString(),
                    commission._id.toString(),
                    undefined,
                    undefined,
                    true, // isLocked
                    undefined, // lockExpiresAt (set on delivery)
                    "Order",
                    item.order.toString(),
                    order.paymentMethod
                );
            }
        }

        console.log(`Commissions processed for order ${orderId}`);
    } catch (error) {
        console.error("Error creating commissions:", error);
        throw error;
    }
};

/**
 * Distribute commissions for an order (Pending -> Paid)
 */
export const distributeCommissions = async (orderId: string) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const order = await (Order as any).findById(orderId).session(session);
        if (!order) {
            throw new Error("Order not found");
        }

        // Check if order is delivered
        if (order.status !== "Delivered") {
            throw new Error(
                "Commissions can only be distributed for delivered orders",
            );
        }

        if (order.paymentMethod && order.paymentMethod.toUpperCase() === "COD") {
            console.log(`[Commission] Delegating COD order ${order.orderNumber} to processCODOrderDelivery`);
            // Commit then end session before calling processCODOrderDelivery which manages its own session
            await session.commitTransaction();
            session.endSession();
            await processCODOrderDelivery(orderId);

            // Fetch the commissions created by processCODOrderDelivery to return them
            const codCommissions = await Commission.find({ order: orderId });

            return {
                success: true,
                message: "COD Commissions processed or already exists",
                data: {
                    commissions: codCommissions,
                },
            };
        }

        // Find Pending commissions (for Online orders)
        const pendingCommissions = await Commission.find({
            order: orderId,
            status: "Pending",
        }).session(session);

        const processedCommissions: any[] = [];

        // Group by Seller to credit wallet once per seller
        const sellerEarnings = new Map<
            string,
            { netAmount: number; commissionIds: string[] }
        >();

        for (const comm of pendingCommissions) {
            // Update status to Paid
            comm.status = "Paid";
            comm.paidAt = new Date();
            await comm.save({ session });
            processedCommissions.push(comm);

            // Group for wallet credit
            if (comm.type === "SELLER" && comm.seller) {
                const sellerId = comm.seller.toString();
                const netAmount = comm.orderAmount - comm.commissionAmount;

                if (!sellerEarnings.has(sellerId)) {
                    sellerEarnings.set(sellerId, { netAmount: 0, commissionIds: [] });
                }
                const data = sellerEarnings.get(sellerId)!;
                data.netAmount += netAmount;
                data.commissionIds.push(comm._id.toString());
            }
        }

        // Credit Seller Wallets
        for (const [sellerId, data] of sellerEarnings.entries()) {
            await creditWallet(
                sellerId,
                "SELLER",
                data.netAmount,
                `Sale proceeds for order ${order.orderNumber}`,
                orderId,
                data.commissionIds[0], // Link to first commission for ref
                session,
            );
        }

        // Handle Delivery Boy Commission (For Prepaid/Online Orders)
        if (order.deliveryBoy) {
            const deliveryBoyId = order.deliveryBoy.toString();
            const existingDeliveryComm = await Commission.findOne({
                order: orderId,
                type: "DELIVERY_BOY",
            }).session(session);

            if (!existingDeliveryComm) {
                console.log(
                    `Creating missing commission for Delivery Boy ${deliveryBoyId}`,
                );

                // Calculate Commission Logic using centralized breakdown
                const breakdown = await calculateOrderBreakdown(orderId, session);
                const commissionAmount = breakdown.deliveryBoyCommission;

                // Create Commission Record
                const newComm = await Commission.create(
                    [
                        {
                            order: order._id,
                            deliveryBoy: order.deliveryBoy,
                            type: "DELIVERY_BOY",
                            orderAmount: order.subtotal || breakdown.totalOrderAmount,
                            commissionRate: 0, // Not used for distance based
                            commissionAmount: Math.round(commissionAmount * 100) / 100,
                            deliveryBasePay: breakdown.deliveryBasePay,
                            deliveryKmCommission: breakdown.deliveryKmCommission,
                            status: "Paid",
                            paidAt: new Date(),
                        },
                    ],
                    { session },
                );

                const comm = newComm[0];
                processedCommissions.push(comm);

                // Credit Wallet Immediately
                await creditWallet(
                    deliveryBoyId,
                    "DELIVERY_BOY",
                    comm.commissionAmount,
                    `Delivery earning for order ${order.orderNumber}`,
                    orderId,
                    comm._id.toString(),
                    session,
                );
            } else if (
                existingDeliveryComm &&
                existingDeliveryComm.status === "Pending"
            ) {
                // If it existed as pending, mark as paid and credit
                existingDeliveryComm.status = "Paid";
                existingDeliveryComm.paidAt = new Date();
                await existingDeliveryComm.save({ session });
                processedCommissions.push(existingDeliveryComm);

                await creditWallet(
                    deliveryBoyId,
                    "DELIVERY_BOY",
                    existingDeliveryComm.commissionAmount,
                    `Delivery earning for order ${order.orderNumber}`,
                    orderId,
                    existingDeliveryComm._id.toString(),
                    session,
                );
            }
        }

        // For Online orders, update Platform Wallet Admin Earnings
        try {
            const platformWallet = await PlatformWallet.getWallet();
            const breakdown = await calculateOrderBreakdown(orderId, session);

            platformWallet.totalAdminEarning += breakdown.totalAdminEarning;
            await platformWallet.save({ session });
        } catch (pwError) {
            console.error("Error updating platform wallet admin earnings in distributeCommissions:", pwError);
        }

        // Activate return window for the prepaid order items
        await activateReturnWindow(orderId, order.deliveredAt || new Date(), session);

        await session.commitTransaction();

        return {
            success: true,
            message: "Commissions distributed successfully",
            data: {
                commissions: processedCommissions,
            },
        };

    } catch (error: any) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        console.error("Error distributing commissions:", error);
        return {
            success: false,
            message: error.message || "Failed to distribute commissions",
        };
    } finally {
        session.endSession();
    }
};

/**
 * Process pending COD commissions when delivery boy pays admin
 */
export const processPendingCODPayouts = async (
    deliveryBoyId: string,
    amountPaid: number,
    session?: mongoose.ClientSession,
) => {
    try {
        // Round amount paid for precision
        let remainingAmount = Math.round(amountPaid * 100) / 100;

        // Find all orders delivered by this delivery boy that have pending SELLER commissions
        const pendingCommissions = await Commission.find({
            type: "SELLER",
            status: "Pending",
        })
            .populate({
                path: "order",
                match: { deliveryBoy: deliveryBoyId, paymentMethod: "COD" },
            })
            .session(session || null)
            .sort({ createdAt: 1 }); // FIFO

        // Filter out commissions where order didn't match the populate criteria
        const validCommissions = pendingCommissions.filter(
            (comm) => comm.order !== null,
        );

        const processedOrders = new Set<string>();
        const PlatformWallet = (await import("../models/PlatformWallet")).default;
        let platformWallet = await PlatformWallet.findOne().session(session || null);

        for (const comm of validCommissions) {
            if (remainingAmount <= 0.01) break; // Use small epsilon

            const order = comm.order as any;

            // Calculate how much this order contributes to the admin payout
            const deliveryComm = await Commission.findOne({
                order: order._id,
                type: "DELIVERY_BOY",
            }).session(session || null);

            if (!deliveryComm) continue;

            // Amount delivery boy owes for this order = Total - Delivery Commission
            const orderAdminPayoutPart = Math.round((order.total - deliveryComm.commissionAmount) * 100) / 100;

            // We process the commission if the amount paid covers this order's part (with small epsilon)
            if (remainingAmount >= orderAdminPayoutPart - 0.01) {
                comm.status = "Paid";
                comm.paidAt = new Date();
                comm.releaseStatus = "Locked";
                comm.paymentType = "COD";
                await comm.save({ session });

                // Credit Seller Wallet
                const netEarning = Math.round((comm.orderAmount - comm.commissionAmount) * 100) / 100;
                if (comm.seller) {
                    await creditWallet(
                        comm.seller.toString(),
                        "SELLER",
                        netEarning,
                        `Sale proceeds for COD order ${order.orderNumber} (Delivery boy payout confirmed)`,
                        order._id.toString(),
                        comm._id.toString(),
                        session,
                        undefined,
                        true, // isLocked
                        undefined, // lockExpiresAt (set by activateReturnWindow)
                        "Order",
                        order._id.toString(),
                        "COD"
                    );

                    // Re-calculate / activate return window since order is delivered
                    await activateReturnWindow(order._id.toString(), order.deliveredAt || new Date(), session);

                    // Update platform wallet counters for this specifically processed order
                    if (platformWallet) {
                        const breakdown = await calculateOrderBreakdown(order._id.toString(), session);

                        platformWallet.totalAdminEarning += breakdown.totalAdminEarning;
                    }
                }

                remainingAmount -= orderAdminPayoutPart;
                processedOrders.add(order.orderNumber);
            }
        }

        if (platformWallet) {
            await platformWallet.save({ session });
        }

        console.log(
            `[COD Payout] Processed ${processedOrders.size} orders for delivery boy ${deliveryBoyId}. Remaining payment: ${remainingAmount}`,
        );

        return {
            success: true,
            processedCount: processedOrders.size,
            remainingAmount: Math.max(0, remainingAmount),
        };
    } catch (error) {
        console.error("Error processing pending COD payouts:", error);
        throw error;
    }
};

/**
 * Tells the seller which setting a recorded commission rate came from
 */
const getRateSourceText = (sourceType?: string, sourceLabel?: string): string => {
    switch (sourceType) {
        case "SUBSCRIPTION": return "Active subscription";
        case "SELLER": return "Rate set for your store";
        case "GLOBAL": return "Global rate";
        case "CATEGORY":
        case "SUBCATEGORY":
        case "SUBSUBCATEGORY": return sourceLabel || "Category rate";
        default: return "";
    }
};

/**
 * Get commission summary for a user
 */
export const getCommissionSummary = async (
    userId: string,
    userType: "SELLER" | "DELIVERY_BOY",
) => {
    try {
        const query =
            userType === "SELLER" ? { seller: userId } : { deliveryBoy: userId };

        const commissions = await Commission.find(query)
            .populate("order", "orderNumber")
            .populate("orderItem", "taxAmount gstPaidBy")
            .sort({ createdAt: -1 });

        // Orders from before the GST payer was saved follow the seller's GST details
        const seller = userType === "SELLER"
            ? await Seller.findById(userId).select("gstNumber taxNumber gstDocument").lean()
            : null;
        const defaultGstPayer = getOwnGstin(seller) ? "Seller" : "Admin";

        const summary = {
            total: 0,
            paid: 0,
            pending: 0,
            count: commissions.length,
            commissions: commissions.map((c) => ({
                id: c._id,
                // Human-facing order number (ORD-xxxxxxxx), not the raw ObjectId
                orderId: getOrderNumber(c.order),
                amount: c.commissionAmount,
                rate: c.commissionRate,
                rateSource: getRateSourceText(c.commissionSourceType, c.commissionSourceLabel),
                orderAmount: c.orderAmount,
                // Older commissions were charged on the full price
                taxableAmount: c.taxableAmount ?? null,
                // GST inside orderAmount, and who has to pay it to the government
                gstAmount: round((c.orderItem as any)?.taxAmount || 0),
                gstPaidBy: (c.orderItem as any)?.gstPaidBy || defaultGstPayer,
                status: c.status,
                paidAt: c.paidAt,
                createdAt: c.createdAt,
            })),
        };

        commissions.forEach((c) => {
            // For Sellers, earning is Order Amount - Commission Amount
            // For Delivery Boys, earning is the Commission Amount itself
            const earningAmount =
                userType === "SELLER"
                    ? c.orderAmount - c.commissionAmount
                    : c.commissionAmount;

            summary.total += earningAmount;
            if (c.status === "Paid") {
                summary.paid += earningAmount;
            } else if (c.status === "Pending") {
                summary.pending += earningAmount;
            }
        });

        return {
            success: true,
            data: summary,
        };
    } catch (error: any) {
        console.error("Error getting commission summary:", error);
        return {
            success: false,
            message: error.message || "Failed to get commission summary",
        };
    }
};

/**
 * Take back what sellers were credited (locked) at payment for an order that was cancelled
 * before delivery. Safe to call more than once: each commission is only reversed once.
 */
export const reverseCancelledOrderEarnings = async (orderId: string) => {
    await mongoose.connection.transaction(async (session) => {
        const order: any = await Order.findById(orderId).session(session);
        if (!order || !CANCELLED_STATUSES.includes(order.status)) return;

        const commissions = await Commission.find({
            order: orderId,
            type: "SELLER",
            status: "Paid",
            releaseStatus: "Locked",
            lockExpiresAt: null, // only set on delivery
        }).session(session);

        for (const commission of commissions) {
            commission.releaseStatus = "Reversed";
            commission.status = "Cancelled";
            await commission.save({ session });

            const debit = await debitWallet(
                String(commission.seller),
                "SELLER",
                round(commission.orderAmount - commission.commissionAmount),
                `Order #${getOrderNumber(order)} was cancelled`,
                orderId,
                session,
                true, // from the locked balance
                true,
                "Refund",
                String(commission._id),
            );
            if (!debit.success) throw new Error(debit.message);

            await WalletTransaction.updateOne(
                { relatedCommission: commission._id, type: "Credit" },
                { $set: { isLocked: false } },
                { session },
            );
        }
    });
};

/**
 * Take back earnings of cancelled orders that still have them, such as orders
 * cancelled before this was done at cancellation.
 */
export const reverseAllCancelledOrderEarnings = async () => {
    const orderIds = await Commission.distinct("order", {
        type: "SELLER",
        status: "Paid",
        releaseStatus: "Locked",
        lockExpiresAt: null,
    });
    const cancelled = await Order.find({ _id: { $in: orderIds }, status: { $in: CANCELLED_STATUSES } }).select("_id");
    for (const { _id } of cancelled) {
        await reverseCancelledOrderEarnings(String(_id)).catch((err) =>
            console.error(`[CancelledOrder] Failed to take back seller earnings of order ${_id}:`, err)
        );
    }
};

/**
 * Reverse commissions for a cancelled/returned order
 */
export const reverseCommissions = async (orderId: string) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const commissions = await Commission.find({ order: orderId }).session(
            session,
        );

        if (commissions.length === 0) {
            // No commissions to reverse
            return {
                success: true,
                message: "No commissions to reverse",
            };
        }

        for (const commission of commissions) {
            // Only reverse if status is Paid
            if (commission.status === "Paid") {
                commission.status = "Cancelled";
                await commission.save({ session });

                // Debit from wallet
                const userId =
                    commission.type === "SELLER"
                        ? commission.seller
                        : commission.deliveryBoy;
                const userType = commission.type;

                if (userId) {
                    await debitWallet(
                        userId.toString(),
                        userType,
                        commission.commissionAmount,
                        `Commission reversal for cancelled order`,
                        orderId,
                        session,
                    );
                }
            }
        }

        await session.commitTransaction();

        return {
            success: true,
            message: "Commissions reversed successfully",
        };
    } catch (error: any) {
        if (session.inTransaction()) {
            await session.abortTransaction();
        }
        console.error("Error reversing commissions:", error);
        return {
            success: false,
            message: error.message || "Failed to reverse commissions",
        };
    } finally {
        session.endSession();
    }
};

/**
 * COD Order Breakdown Interface
 */
export interface ICODOrderBreakdown {
    orderId: string;
    orderNumber: string;

    // Product breakdown
    productCost: number; // Subtotal of all products
    adminProductCommission: number; // Admin's commission on products
    sellerEarnings: Map<string, number>; // Seller ID -> their earning (product cost - admin commission)

    // Fees
    platformFee: number;

    // Delivery breakdown
    totalDeliveryCharge: number;
    deliveryBoyCommission: number; // Delivery boy's earning from delivery
    deliveryBasePay: number; // Fixed base pay component
    deliveryKmCommission: number; // Distance-based component
    adminDeliveryCommission: number; // Admin's portion of delivery charge

    // Totals
    totalAdminEarning: number; // adminProductCommission + platformFee + adminDeliveryCommission
    totalOrderAmount: number; // Grand total customer pays
    amountDeliveryBoyOwesAdmin: number; // Total - deliveryBoyCommission

    // Metadata
    deliveryBoyId?: string;
    deliveryDistanceKm?: number;
}

/**
 * Calculate complete order breakdown
 */
export const calculateOrderBreakdown = async (
    orderId: string,
    session?: mongoose.ClientSession
): Promise<ICODOrderBreakdown> => {
    try {
        const order = await (Order as any).findById(orderId).populate("items").session(session || null);
        if (!order) {
            throw new Error("Order not found");
        }

        const breakdown: ICODOrderBreakdown = {
            orderId: order._id.toString(),
            orderNumber: order.orderNumber,
            productCost: order.subtotal,
            adminProductCommission: 0,
            sellerEarnings: new Map<string, number>(),
            platformFee: order.platformFee || 0,
            totalDeliveryCharge: order.shipping || 0,
            deliveryBoyCommission: 0,
            deliveryBasePay: 0,
            deliveryKmCommission: 0,
            adminDeliveryCommission: 0,
            totalAdminEarning: 0,
            totalOrderAmount: order.total,
            amountDeliveryBoyOwesAdmin: 0,
            deliveryBoyId: order.deliveryBoy?.toString(),
            deliveryDistanceKm: order.deliveryDistanceKm,
        };

        // 1. Calculate Product Commissions (Admin vs Seller)
        for (const itemId of order.items) {
            const item = await (OrderItem as any).findById(itemId).session(session || null);
            if (!item) continue;

            const product = await (Product as any).findById(item.product).session(session || null);
            if (!product) continue;

            // Once a commission is recorded its rate is final, even if the admin changes rates later
            const recorded = await Commission.findOne({ orderItem: item._id, type: "SELLER" }).session(session || null);
            const commissionRate = recorded
                ? recorded.commissionRate
                : (await getOrderItemCommissionRate(item.product.toString(), item.seller.toString())).rate;

            // Calculate commission and seller earning for this item
            const itemCommission = recorded
                ? recorded.commissionAmount
                : getItemCommission(item, commissionRate).commissionAmount;
            const itemSellerEarning = item.total - itemCommission;

            breakdown.adminProductCommission += itemCommission;

            // Aggregate seller earnings
            const sellerId = item.seller.toString();
            const currentEarning = breakdown.sellerEarnings.get(sellerId) || 0;
            breakdown.sellerEarnings.set(sellerId, currentEarning + itemSellerEarning);
        }

        // 2. Calculate Delivery Commission Split
        if (order.deliveryBoy) {
            const { amount, basePay } = await calculateDeliveryBoyEarning(order);
            breakdown.deliveryBasePay = basePay;
            breakdown.deliveryKmCommission = amount - basePay;
            breakdown.deliveryBoyCommission = amount;

            // Admin gets the rest of the delivery charge
            breakdown.adminDeliveryCommission = Math.max(0, breakdown.totalDeliveryCharge - breakdown.deliveryBoyCommission);

        } else {
            // No delivery boy assigned, all delivery charge goes to admin
            breakdown.adminDeliveryCommission = breakdown.totalDeliveryCharge;
        }

        // 3. Calculate Total Admin Earning
        breakdown.totalAdminEarning =
            breakdown.adminProductCommission +
            breakdown.platformFee +
            breakdown.adminDeliveryCommission;

        // 4. Calculate Amount Delivery Boy Owes Admin
        breakdown.amountDeliveryBoyOwesAdmin =
            breakdown.totalOrderAmount - breakdown.deliveryBoyCommission;

        return breakdown;
    } catch (error: any) {
        console.error("Error calculating COD order breakdown:", error);
        throw error;
    }
};

/**
 * Process COD Order Delivery
 * Called when a COD order is marked as delivered.
 * NOTE: This function deliberately avoids MongoDB sessions/transactions because:
 * 1. All critical writes use atomic $inc operations
 * 2. Idempotency is guaranteed by the existingTx check
 * 3. Sessions cause write conflicts with creditWallet's internal findByIdAndUpdate
 */
export const processCODOrderDelivery = async (orderId: string): Promise<void> => {
    try {
        const order = await (Order as any).findById(orderId);
        if (!order) {
            throw new Error("Order not found");
        }

        if (!order.paymentMethod || order.paymentMethod.toUpperCase() !== "COD") {
            console.log(`[COD Delivery] Skipping non-COD order ${order.orderNumber} (Method: ${order.paymentMethod})`);
            return;
        }

        if (!order.deliveryBoy) {
            throw new Error("Order must have a delivery boy assigned");
        }

        const deliveryBoyId = order.deliveryBoy.toString();

        // Idempotency check — skip if already processed
        const existingTx = await WalletTransaction.findOne({
            userId: deliveryBoyId,
            relatedOrder: orderId,
            description: { $regex: /Delivery earning for COD order/i }
        });

        if (existingTx) {
            console.log(`[COD Delivery] Order ${order.orderNumber} already processed. Skipping.`);
            return;
        }

        // Calculate complete breakdown (no session needed)
        const breakdown = await calculateOrderBreakdown(orderId);
        const isOnlineQR = order.paidVia === "ONLINE_QR";

        console.log(`[COD Delivery] Processing ${order.orderNumber}: total=${breakdown.totalOrderAmount}, isOnlineQR=${isOnlineQR}, commission=${breakdown.deliveryBoyCommission}`);

        // 1. Update cashCollected and pendingAdminPayout atomically (ONLY if physical cash)
        if (!isOnlineQR) {
            const updatedDelivery = await Delivery.findByIdAndUpdate(
                deliveryBoyId,
                {
                    $inc: {
                        cashCollected: breakdown.totalOrderAmount,
                        pendingAdminPayout: breakdown.amountDeliveryBoyOwesAdmin,
                    }
                },
                { new: true }
            );
            
            if (updatedDelivery) {
                const settings = await AppSettings.getSettings();
                const limit = updatedDelivery.cashLimit || settings.riderCashLimit || 500;
                
                if (updatedDelivery.pendingAdminPayout >= limit) {
                    updatedDelivery.paymentStatus = 'Blocked';
                    await updatedDelivery.save();
                    console.log(`[COD Delivery] 🛑 Rider ${deliveryBoyId} BLOCKED. Balance (₹${updatedDelivery.pendingAdminPayout}) >= Limit (₹${limit})`);
                }
            }
            console.log(`[COD Delivery] ✅ Updated rider cashCollected and pendingAdminPayout`);
        }

        // 2. Credit delivery boy's wallet balance
        // skipBalanceUpdate: true ONLY for physical COD because rider already has the cash
        // For Online QR, skipBalanceUpdate: false because admin has the cash and rider needs his commission
        await creditWallet(
            deliveryBoyId,
            "DELIVERY_BOY",
            breakdown.deliveryBoyCommission,
            `Delivery earning for COD order ${order.orderNumber}${isOnlineQR ? " (Paid via QR)" : ""}`,
            orderId,
            undefined,
            undefined,
            !isOnlineQR // skipBalanceUpdate: true if physical cash, false if online QR
        );
        console.log(`[COD Delivery] ✅ Credited ₹${breakdown.deliveryBoyCommission} to rider wallet (Balance update: ${!isOnlineQR ? "SKIPPED" : "YES"})`);

        // 3. Update Platform Wallet (ONLY if physical cash)
        if (!isOnlineQR) {
            try {
                const PlatformWallet = (await import("../models/PlatformWallet")).default;
                await PlatformWallet.findOneAndUpdate(
                    {},
                    { $inc: { pendingFromDeliveryBoy: breakdown.amountDeliveryBoyOwesAdmin } }
                );
            } catch (pwErr) {
                console.error('[COD Delivery] Failed to update platform wallet:', pwErr);
            }
        }

        // 4. Create DELIVERY_BOY Commission Record
        await Commission.create({
            order: orderId,
            deliveryBoy: order.deliveryBoy,
            type: "DELIVERY_BOY",
            orderAmount: order.subtotal || breakdown.totalOrderAmount,
            commissionRate: 0, // Rider pay is base pay + distance, not a percentage
            commissionAmount: breakdown.deliveryBoyCommission,
            deliveryBasePay: breakdown.deliveryBasePay,
            deliveryKmCommission: breakdown.deliveryKmCommission,
            status: "Paid",
            paidAt: new Date(),
        });
        console.log(`[COD Delivery] ✅ Created DELIVERY_BOY commission record`);

        // 5. Create SELLER Commission Records
        const sellerEarningsArray = Array.from(breakdown.sellerEarnings.entries());
        for (const [sellerId] of sellerEarningsArray) {
            // ✅ Subscription check: fetch seller to see if they are on subscription model
            const sellerDoc = await Seller.findById(sellerId);
            const isSubscriptionSeller = sellerDoc?.businessModel === 'Subscription' && sellerDoc?.subscriptionStatus === 'Active';

            const orderItems = await (OrderItem as any).find({ order: orderId, seller: sellerId });
            for (const item of orderItems) {
                const commissionInfo = await getOrderItemCommissionRate(item.product.toString(), item.seller.toString());
                const commRate = commissionInfo.rate; // 0 for subscription sellers
                const { taxableAmount, commissionAmount: itemCommission } = getItemCommission(item, commRate);
                const netEarning = item.total - itemCommission; // Full amount for subscription sellers

                console.log(
                    `[COD Commission] Seller ${sellerId} Model: ${sellerDoc?.businessModel}, Rate: ${commRate}%, Commission: ₹${itemCommission}, Net: ₹${netEarning}`
                );

                const commission = await Commission.create({
                    order: orderId,
                    orderItem: item._id,
                    seller: sellerId,
                    type: "SELLER",
                    orderAmount: item.total,
                    taxableAmount,
                    commissionRate: commRate,
                    commissionAmount: itemCommission,
                    status: isOnlineQR ? "Paid" : "Pending",
                    paidAt: isOnlineQR ? new Date() : null,
                    releaseStatus: "Locked",
                    paymentType: "COD",
                    commissionSourceType: commissionInfo.sourceType,
                    commissionSourceId: commissionInfo.sourceId ? new mongoose.Types.ObjectId(commissionInfo.sourceId) : undefined,
                    commissionSourceLabel: commissionInfo.sourceLabel,
                });

                // For Online QR, credit seller wallet immediately
                if (isOnlineQR) {
                    const walletLabel = isSubscriptionSeller
                        ? `Sale proceeds from COD Order ${order.orderNumber} (Subscription — 0% Commission, Paid via QR)`
                        : `Sale proceeds from COD Order ${order.orderNumber} (Paid via QR)`;

                    await creditWallet(
                        sellerId.toString(),
                        "SELLER",
                        netEarning,
                        walletLabel,
                        orderId,
                        commission._id.toString(),
                        undefined,
                        undefined,
                        true, // isLocked
                        undefined, // lockExpiresAt (set below)
                        "Order",
                        orderId,
                        "COD"
                    );

                    // Re-calculate / activate return window since order is delivered
                    await activateReturnWindow(orderId, order.deliveredAt || new Date());
                }
            }
        }
        console.log(`[COD Delivery] ✅ Created SELLER commission records (Status: ${isOnlineQR ? "Paid" : "Pending"})`);

    } catch (error: any) {
        console.error("Error processing COD order delivery:", error);
        throw error;
    }
};

/**
 * Settle an order the seller delivered without a rider.
 * Paid online: every item is credited once and stays locked for the return window.
 * Cash: the seller already holds the customer's money, so only the commission is taken from the wallet.
 */
export const settleSellerDeliveredOrder = async (orderId: string): Promise<void> => {
    const order = await (Order as any).findById(orderId);
    if (!order) throw new Error("Order not found");

    if ((order.paymentMethod || "").toUpperCase() !== "COD") {
        if (order.paymentStatus !== "Paid") {
            console.warn(`[Commission] Order ${order.orderNumber} is not paid. Seller not credited.`);
            return;
        }
        // The return window is only set once an order has been settled
        const settled = await Commission.exists({ order: orderId, type: "SELLER", lockExpiresAt: { $ne: null } });
        if (settled) return;

        await createPendingCommissions(orderId); // does nothing if they were created at payment
        const result = await distributeCommissions(orderId);
        if (!result.success) throw new Error(result.message);
        return;
    }

    if (order.paidVia === "ONLINE_QR") {
        // The admin has this money, not the seller, so it must not be settled as cash
        console.error(`[Commission] Order ${order.orderNumber} was paid by QR but has no rider. Settle it manually.`);
        return;
    }

    const items = await (OrderItem as any).find({ order: orderId });
    for (const item of items) {
        if (await Commission.exists({ orderItem: item._id, type: "SELLER" })) continue;

        const info = await getOrderItemCommissionRate(item.product.toString(), item.seller.toString());
        const { taxableAmount, commissionAmount } = getItemCommission(item, info.rate);

        // The record and the deduction are saved together or not at all
        await mongoose.connection.transaction(async (session) => {
            await Commission.create([{
                order: orderId,
                orderItem: item._id,
                seller: item.seller,
                type: "SELLER",
                orderAmount: item.total,
                taxableAmount,
                commissionRate: info.rate,
                commissionAmount,
                status: "Paid",
                paidAt: new Date(),
                // Nothing is held for the seller, so there is nothing to release later
                releaseStatus: "Released",
                releasedAt: new Date(),
                paymentType: "COD",
                commissionSourceType: info.sourceType,
                commissionSourceId: info.sourceId ? new mongoose.Types.ObjectId(info.sourceId) : undefined,
                commissionSourceLabel: info.sourceLabel,
            }], { session });

            // A completed return takes this amount off again
            await Seller.updateOne(
                { _id: item.seller },
                { $inc: { lifetimeEarnings: item.total - commissionAmount } },
                { session }
            );

            if (commissionAmount > 0) {
                const debit = await debitWallet(
                    item.seller.toString(),
                    "SELLER",
                    commissionAmount,
                    `Commission for cash Order #${order.orderNumber} (${info.rate}%)`,
                    orderId,
                    session,
                    false,
                    true, // may go below zero; later earnings cover it
                    "Order",
                    orderId
                );
                if (!debit.success) throw new Error(debit.message);
            }
        });

        await PlatformWallet.updateOne({}, { $inc: { totalAdminEarning: commissionAmount } });
    }
};

/**
 * Activate Return Window for Order Items
 * Calculates lock expiration time based on product-level maxReturnDays and stamps commission + transactions.
 */
export const activateReturnWindow = async (
    orderId: string,
    deliveredAt: Date,
    session?: mongoose.ClientSession
): Promise<void> => {
    try {
        console.log(`[activateReturnWindow] Activating return window locks for Order ${orderId} delivered at ${deliveredAt}`);
        const order = await (Order as any).findById(orderId).session(session || null);
        if (!order) {
            console.error(`[activateReturnWindow] Order ${orderId} not found`);
            return;
        }

        const commissions = await Commission.find({ order: orderId, type: "SELLER" }).session(session || null);
        console.log(`[activateReturnWindow] Found ${commissions.length} seller commissions for Order ${orderId}`);

        for (const comm of commissions) {
            let maxReturnDays = 7; // standard default fallback

            if (comm.orderItem) {
                const item = await (OrderItem as any).findById(comm.orderItem).session(session || null);
                if (item && item.product) {
                    const product = await (Product as any).findById(item.product).session(session || null);
                    if (product && typeof product.maxReturnDays === 'number') {
                        maxReturnDays = product.maxReturnDays;
                        console.log(`[activateReturnWindow] Item ${item._id} uses custom product maxReturnDays of ${maxReturnDays}`);
                    }
                }
            }

            const lockExpiresAt = new Date(deliveredAt.getTime() + maxReturnDays * 24 * 60 * 60 * 1000);
            comm.lockExpiresAt = lockExpiresAt;
            comm.releaseStatus = "Locked";
            comm.paymentType = order.paymentMethod;
            await comm.save({ session });

            // Update matching wallet transaction so the seller sees lockExpiresAt in dashboard
            await WalletTransaction.findOneAndUpdate(
                { relatedCommission: comm._id },
                { $set: { lockExpiresAt, isLocked: true } }
            ).session(session || null);

            console.log(`[activateReturnWindow] Locked commission ${comm._id} until ${lockExpiresAt.toISOString()}`);
        }
    } catch (error) {
        console.error(`[activateReturnWindow] Error activating return window for Order ${orderId}:`, error);
    }
};


