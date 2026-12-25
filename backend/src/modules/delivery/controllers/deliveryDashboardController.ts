// @ts-nocheck
import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import Delivery from "../../../models/Delivery";
import Order from "../../../models/Order";
import FAQ from "../../../models/FAQ";
import AppSettings from "../../../models/AppSettings";
import mongoose from "mongoose";
import Return from "../../../models/Return";
import { getIndiaToday, getRiderEarnings } from "../../../services/riderEarningsService";
import { getOrderEtas } from "../../../services/riderTrackingService";

// Orders the rider still has to deliver. "Processed" is an order that was just
// accepted by the rider or assigned by the admin.
const PENDING_STATUSES = ["Processed", "Ready for pickup", "Out for Delivery", "Picked Up", "Assigned", "In Transit"];
// The admin can also assign a rider before the seller has accepted
const ASSIGNED_EARLY_STATUSES = ["Received", "Accepted"];

/**
 * Get Dashboard Stats
 * Returns: Daily Collection, Cash Balance, Pending Orders, All Orders, etc.
 */
export const getDashboardStats = asyncHandler(async (req: Request, res: Response) => {
    // Assuming user ID is attached to req.user by auth middleware
    const deliveryId = req.user?.userId;

    if (!deliveryId) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    // 1. Fetch Delivery Partner Details (for Cash Balance)
    const deliveryPartner = await Delivery.findById(deliveryId);
    if (!deliveryPartner) {
        return res.status(404).json({ success: false, message: "Delivery partner not found" });
    }

    const { start: todayStart, end: todayEnd } = getIndiaToday();

    // 2. Fetch Orders Assigned to this Partner
    // We need:
    // - Pending Orders (Ready for pickup, Out for delivery, Picked Up)
    // - Today's All Orders (Created today OR Delivered today?) -> "Today's All Order" usually means active + completed today
    // - Today's Delivered Orders (for Earnings & Collection)
    // - Return Orders

    const objectId = new mongoose.Types.ObjectId(deliveryId);

    // Aggregation to get counts in one go
    const stats = await Order.aggregate([
        {
            $match: {
                deliveryBoy: objectId,
                // We consider orders active or touching today
            }
        },
        {
            $group: {
                _id: null,
                // Pending: Active statuses
                pendingOrders: {
                    $sum: {
                        $cond: [{
                            $or: [
                                { $in: ["$status", PENDING_STATUSES] },
                                { $and: [{ $eq: ["$assignedByAdmin", true] }, { $in: ["$status", ASSIGNED_EARLY_STATUSES] }] }
                            ]
                        }, 1, 0]
                    }
                },
                // All Orders Today: Created today OR Updated today
                allOrdersToday: {
                    $sum: {
                        $cond: [{ $and: [{ $gte: ["$updatedAt", todayStart] }, { $lte: ["$updatedAt", todayEnd] }] }, 1, 0]
                    }
                },
                // Return Orders Today
                returnOrdersToday: {
                    $sum: {
                        $cond: [
                            {
                                $and: [
                                    { $in: ["$status", ["Returned", "Cancelled"]] },
                                    { $gte: ["$updatedAt", todayStart] },
                                    { $lte: ["$updatedAt", todayEnd] }
                                ]
                            }, 1, 0]
                    }
                },
                // Daily Collection: cash taken for COD orders delivered TODAY
                // (COD orders paid by QR went straight to the admin)
                dailyCollection: {
                    $sum: {
                        $cond: [
                            {
                                $and: [
                                    { $eq: ["$status", "Delivered"] },
                                    { $eq: ["$paymentMethod", "COD"] },
                                    { $ne: ["$paidVia", "ONLINE_QR"] },
                                    { $gte: ["$deliveredAt", todayStart] },
                                    { $lte: ["$deliveredAt", todayEnd] }
                                ]
                            },
                            "$total", // Sum the order total
                            0
                        ]
                    }
                },
                todayDeliveredCount: {
                    $sum: {
                        $cond: [
                            {
                                $and: [
                                    { $eq: ["$status", "Delivered"] },
                                    { $gte: ["$deliveredAt", todayStart] },
                                    { $lte: ["$deliveredAt", todayEnd] }
                                ]
                            }, 1, 0
                        ]
                    }
                },
                // Total Completed Deliveries (Lifetime)
                totalDeliveredCount: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Delivered"] }, 1, 0]
                    }
                }

            }
        }
    ]);

    const result = stats[0] || {
        pendingOrders: 0,
        allOrdersToday: 0,
        returnOrdersToday: 0,
        dailyCollection: 0,
        todayDeliveredCount: 0,
        totalDeliveredCount: 0
    };

    const earnings = await getRiderEarnings(deliveryId);

    // Fetch list of Pending Orders for the "Today's Pending Order" section
    const pendingOrdersList = await Order.find({
        deliveryBoy: deliveryId,
        $or: [
            { status: { $in: PENDING_STATUSES } },
            { assignedByAdmin: true, status: { $in: ASSIGNED_EARLY_STATUSES } }
        ]
    })
        .select("orderNumber customerName deliveryAddress status total pickupLocations sellerPickups assignedByAdmin") // Select necessary fields
        .sort({ assignedAt: -1, createdAt: -1 }) // Newest assignment first, even for an older order
        .limit(5);

    // Format pending list for Frontend
    const etas = await getOrderEtas(pendingOrdersList, deliveryId);
    const formattedPendingList = pendingOrdersList.map(order => ({
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        status: order.status, // Map backend status to frontend status if needed
        address: `${order.deliveryAddress.address}, ${order.deliveryAddress.city}`, // Simplify address
        totalAmount: order.total,
        assignedByPlatform: !!order.assignedByAdmin,
        estimatedDeliveryTime: etas.get(String(order._id)) || null
    }));

    let finalStatus = deliveryPartner.status;
    let finalRejectionReason = deliveryPartner.rejectionReason;

    // Auto-inactive (Rejected) UI logic for missed Police Verification
    if (finalStatus === "Active" &&
        !deliveryPartner.policeVerificationForm &&
        (!deliveryPartner.policeVerificationDeadline || new Date(deliveryPartner.policeVerificationDeadline) < new Date())
    ) {
        finalStatus = "Rejected";
        finalRejectionReason = "Police Verification Document is missing or deadline missed. Please upload your document to reactivate your account.";
    }

    const settings = await AppSettings.getSettings();
    const riderCashLimit = deliveryPartner.cashLimit || settings.riderCashLimit || 500;
    const isCashLimitReached = deliveryPartner.pendingAdminPayout >= riderCashLimit;

    // Fetch total return items currently with the rider (custody is "With Rider" or status is "Picked Up")
    const returnItemsCount = await Return.aggregate([
        {
            $match: {
                deliveryBoy: objectId,
                $or: [
                    { productCustody: "With Rider" },
                    { pickupStatus: "Picked Up" }
                ]
            }
        },
        {
            $group: {
                _id: null,
                totalQty: { $sum: "$quantity" }
            }
        }
    ]);
    const returnItems = returnItemsCount[0]?.totalQty || 0;
    // Return pickups this rider still has to finish
    const openReturnPickups = await Return.countDocuments({
        deliveryBoy: objectId,
        $or: [{ pickupStatus: "Picked Up" }, { pickupStatus: "Assigned", status: "Approved" }]
    });

    return res.status(200).json({
        success: true,
        data: {
            dailyCollection: result.dailyCollection,
            cashBalance: deliveryPartner.cashCollected, // This field stores total cash holding
            pendingAdminPayout: deliveryPartner.pendingAdminPayout,
            cashLimit: riderCashLimit,
            isCashLimitReached: isCashLimitReached,
            pendingOrders: result.pendingOrders,
            allOrders: result.allOrdersToday,
            returnOrders: result.returnOrdersToday + openReturnPickups,
            returnItems: returnItems,
            todayEarning: earnings.today,
            totalEarning: earnings.total,
            todayDeliveredCount: result.todayDeliveredCount,
            totalDeliveredCount: result.totalDeliveredCount,
            pendingOrdersList: formattedPendingList,
            policeVerificationForm: deliveryPartner.policeVerificationForm,
            policeVerificationDeadline: deliveryPartner.policeVerificationDeadline,
            status: finalStatus,
            rejectionReason: finalRejectionReason
        }
    });

});

/**
 * Get Help & Support Data
 */
export const getHelpSupport = asyncHandler(async (_req: Request, res: Response) => {
    // Fetch dynamic FAQs where role is "Delivery Partner" or "All"
    const faqItems = await FAQ.find({
        status: "Active",
        role: { $in: ["Delivery Partner", "All"] }
    }).sort({ createdAt: -1 });

    const settings = await AppSettings.getSettings();

    const contactOptions = [
        { label: 'Call Support', value: settings.supportPhone || settings.contactPhone || 'N/A', icon: 'phone' },
        { label: 'Email Support', value: settings.supportEmail || settings.contactEmail || 'N/A', icon: 'email' }
    ];

    res.status(200).json({
        success: true,
        data: {
            faqs: faqItems.map(f => ({
                question: f.question,
                answer: f.answer
            })),
            contact: contactOptions
        }
    });
});
