// @ts-nocheck
import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import Order from "../../../models/Order";
import { notifySellersOfOrderUpdate } from "../../../services/sellerNotificationService";
import { getOrderPickupPoint, getOrderPickupPoints } from "../../../services/pickupLocationService";
import { ensureRoadDistance } from "../../../services/mapService";
import OrderItem from "../../../models/OrderItem";
import Seller from "../../../models/Seller";
import { 
    checkDeliveryOtp,
    generateDeliveryOtp,
    markDeliveredWithOtp,
    verifyDeliveryOtp,
    verifySellerPickupOtp
} from "../../../services/deliveryOtpService";
import { generateOTP } from "../../../services/otpService";
import { getIndiaToday } from "../../../services/riderEarningsService";
import { processOrderStatusTransition } from "../../../services/orderService";
import { canChangeOrderStatus, getStatusChangeError, saveIfStatusIs } from "../../../utils/orderStatus";
import { getOrderEtas, requestPickupOtp } from "../../../services/riderTrackingService";
import { sendNotification, sendOrderStatusNotification } from "../../../services/notificationService";
import Return from "../../../models/Return";
import { notifySellerOfReturnDebit } from "../../../services/returnChargesService";
import { getAvailableReturnPickups, handleReturnPickupAcceptance, handleReturnPickupRejection } from "../../../services/returnNotificationService";
import AppSettings from "../../../models/AppSettings";
import { getAvailableOrdersForRider } from "../../../services/orderNotificationService";
import Delivery from "../../../models/Delivery";
import WalletTransaction from "../../../models/WalletTransaction";
import { findOrderNumber, getOrderNumber } from "../../../utils/orderNumber";

/**
 * Helper to map order items for response
 */
const mapOrderItems = (items: any[]) => {
    if (!items || !Array.isArray(items)) return [];
    return items.map((item: any) => ({
        name: item.productName || "Unknown Item",
        quantity: item.quantity || 0,
        price: item.total || 0, // Using total price for the line item
        image: item.productImage
    }));
};

/** Pickup progress for the rider app. Never includes the OTP: the seller tells it to the rider. */
const mapSellerPickups = (order: any) =>
    (order.sellerPickups || []).map((p: any) => ({
        seller: String(p.seller),
        arrivedAt: p.arrivedAt,
        pickedUpAt: p.pickedUpAt,
        otpRequested: !!p.pickupOtp
    }));

const withoutPickupOtps = (order: any) => ({
    ...(order.toObject ? order.toObject() : order),
    sellerPickups: mapSellerPickups(order)
});

/** Settle a delivered order and tell the customer, rider and sellers */
const finishDelivery = async (req: Request, order: any, previousStatus: string) => {
    const id = String(order._id);
    try {
        await processOrderStatusTransition(id, 'Delivered', previousStatus);
    } catch (transitionError: any) {
        // The order is already marked as delivered
        console.error('Error processing order status transition:', transitionError);
    }

    const io = (req.app as any).get("io");
    if (!io) return;
    const event = { orderId: id, orderNumber: order.orderNumber };
    io.to(`order-${id}`).emit('order-delivered', { ...event, message: 'Order has been delivered successfully' });
    io.to(`delivery-${order.deliveryBoy}`).emit('order-delivered', { ...event, message: 'Order delivered successfully' });
    notifySellersOfOrderUpdate(io, order, 'STATUS_UPDATE');
};

/**
 * Get All Orders History
 * Returns all past orders with pagination
 */
export const getAllOrdersHistory = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user?.userId;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const orders = await Order.find({ deliveryBoy: deliveryId })
        .populate("items") // Populate OrderItems
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

    const total = await Order.countDocuments({ deliveryBoy: deliveryId });

    // Format orders for frontend
    const etas = await getOrderEtas(orders, deliveryId);
    const formattedOrders = orders.map(order => ({
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        paidVia: order.paidVia,
        qrPaymentStatus: order.qrPaymentStatus,

        address: `${order.deliveryAddress?.address || ''}, ${order.deliveryAddress?.city || ''}`,
        deliveryAddress: order.deliveryAddress,
        totalAmount: order.total,
        items: mapOrderItems(order.items),
        createdAt: order.createdAt,
        estimatedDeliveryTime: etas.get(String(order._id)) || null
    }));

    res.status(200).json({
        success: true,
        data: formattedOrders,
        pagination: {
            current: page,
            pages: Math.ceil(total / limit),
            total
        }
    });
});

/**
 * Get Today's Assigned Orders
 */
export const getTodayOrders = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user?.userId;

    const { start: todayStart, end: todayEnd } = getIndiaToday();

    const orders = await Order.find({
        deliveryBoy: deliveryId,
        $or: [
            { createdAt: { $gte: todayStart, $lte: todayEnd } }, // Created today
            { updatedAt: { $gte: todayStart, $lte: todayEnd } }  // OR Updated today
        ]
    })
        .populate("items")
        .sort({ updatedAt: -1 });

    const etas = await getOrderEtas(orders, deliveryId);
    const formattedOrders = orders.map(order => ({
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        paidVia: order.paidVia,
        qrPaymentStatus: order.qrPaymentStatus,

        address: `${order.deliveryAddress?.address || ''}, ${order.deliveryAddress?.city || ''}`,
        deliveryAddress: order.deliveryAddress,
        items: mapOrderItems(order.items), // Real items
        totalAmount: order.total,
        estimatedDeliveryTime: etas.get(String(order._id)) || null,
        createdAt: order.createdAt,
        // Distance calculation to be implemented. sending null/undefined for now to avoid fake data
        distance: null
    }));

    return res.status(200).json({
        success: true,
        data: formattedOrders
    });
});

/**
 * Get Pending Orders
 */
export const getPendingOrders = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user?.userId;

    // Pending statuses: Processed, Ready for pickup, Out for Delivery, Picked Up, Assigned, In Transit
    const orders = await Order.find({
        deliveryBoy: deliveryId,
        status: { $in: ["Processed", "Ready for pickup", "Out for Delivery", "Picked Up", "Assigned", "In Transit"] }
    })
        .populate("items")
        .sort({ createdAt: -1 });

    const etas = await getOrderEtas(orders, deliveryId);
    const formattedOrders = orders.map(order => ({
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        paidVia: order.paidVia,
        qrPaymentStatus: order.qrPaymentStatus,
        address: `${order.deliveryAddress?.address || ''}, ${order.deliveryAddress?.city || ''}`,
        items: mapOrderItems(order.items), // Real items
        totalAmount: order.total,
        estimatedDeliveryTime: etas.get(String(order._id)) || null,
        createdAt: order.createdAt,
        distance: null
    }));

    return res.status(200).json({
        success: true,
        data: formattedOrders
    });
});

/**
 * Orders this rider can still accept or reject (inside the offer window).
 * The app shows the Accept/Reject popup for these when it is opened.
 */
export const getAvailableOrders = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user?.userId;
    const orders = await getAvailableOrdersForRider(String(deliveryId));
    return res.status(200).json({ success: true, data: orders });
});

/**
 * Return pickups still open for this rider to accept or reject
 */
export const getAvailableReturns = asyncHandler(async (req: Request, res: Response) => {
    const returns = await getAvailableReturnPickups(String(req.user?.userId));
    return res.status(200).json({ success: true, data: returns });
});

/**
 * Get Specific Order Details
 */
export const getOrderDetails = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const order = await Order.findById(id).populate("items");

    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    const formattedOrder = {
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        address: `${order.deliveryAddress?.address || ''}, ${order.deliveryAddress?.city || ''}`,
        deliveryAddress: order.deliveryAddress,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        paidVia: order.paidVia,
        qrPaymentStatus: order.qrPaymentStatus,
        qrExpiryAt: order.qrExpiryAt,
        items: mapOrderItems(order.items), // Real populated items
        sellerPickups: mapSellerPickups(order),
        totalAmount: order.total,
        createdAt: order.createdAt,
        distance: null
    };

    return res.status(200).json({
        success: true,
        data: formattedOrder
    });
});

/**
 * Update Order Status
 */
export const updateOrderStatus = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status } = req.body;
    const deliveryId = req.user?.userId;

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() != deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Pickup and delivery are confirmed with an OTP, never by setting the status
    if (['Picked up', 'Out for Delivery', 'Delivered'].includes(status)) {
        return res.status(400).json({
            success: false,
            message: status === 'Delivered'
                ? "Enter the customer's OTP to complete the delivery"
                : "Enter the seller's pickup OTP to confirm the pickup"
        });
    }

    if (!status || !canChangeOrderStatus(order.status, status)) {
        return res.status(400).json({
            success: false,
            message: status ? getStatusChangeError(order.status, status) : "Status is required"
        });
    }

    const previousStatus = order.status;
    order.status = status;
    if (!(await saveIfStatusIs(order, previousStatus))) {
        return res.status(409).json({ success: false, message: "Order was just updated. Please refresh and try again" });
    }

    // Trigger customer notification for delivery status update
    if (order.customer && status) {
        try {
            sendOrderStatusNotification(
                order._id.toString(),
                order.customer.toString(),
                status
            ).catch((err) => console.error(`Error notifying customer of delivery status update (${status}):`, err));
        } catch (custErr) {
            console.error("Error dispatching customer notification from delivery update:", custErr);
        }
    }

    return res.status(200).json({
        success: true,
        message: `Order status updated to ${status}`,
        data: withoutPickupOtps(order)
    });
});

/**
 * Get Return Orders
 */
export const getReturnOrders = asyncHandler(async (req: Request, res: Response) => {
    const deliveryId = req.user?.userId;

    const [orders, returnPickups] = await Promise.all([
        Order.find({
            deliveryBoy: deliveryId,
            status: { $in: ["Returned", "Cancelled", "Rejected"] }
        })
            .populate("items")
            .sort({ updatedAt: -1 }),
        Return.find({ deliveryBoy: deliveryId })
            .populate("order", "orderNumber customerName customerPhone deliveryAddress")
            .populate("orderItem", "productName productImage unitPrice")
            .sort({ assignedAt: -1 })
            .lean()
    ]);

    // Items this rider collects from customers; the ones still to do come first
    const isOpen = (r: any) =>
        r.pickupStatus === "Picked Up" || (r.pickupStatus === "Assigned" && r.status === "Approved");
    const formattedPickups = returnPickups
        .filter((r: any) => r.order)
        .sort((a: any, b: any) => Number(isOpen(b)) - Number(isOpen(a)))
        .map((r: any) => {
            const amount = (r.orderItem?.unitPrice || 0) * r.quantity;
            return {
                id: r._id,
                returnId: r._id,
                orderId: getOrderNumber(r.order),
                customerName: r.order.customerName,
                customerPhone: r.order.customerPhone,
                // Rejected before the rider collected it: nothing to pick up any more
                status: r.status === "Rejected" && r.pickupStatus === "Assigned" ? "Cancelled" : r.pickupStatus,
                address: `${r.order.deliveryAddress?.address || ''}, ${r.order.deliveryAddress?.city || ''}`,
                items: mapOrderItems([{ ...r.orderItem, quantity: r.quantity, total: amount }]),
                totalAmount: amount,
                createdAt: r.assignedAt || r.createdAt,
                distance: null
            };
        });

    const formattedOrders = orders.map(order => ({
        id: order._id,
        orderId: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        paidVia: order.paidVia,
        qrPaymentStatus: order.qrPaymentStatus,
        address: `${order.deliveryAddress?.address || ''}, ${order.deliveryAddress?.city || ''}`,
        items: mapOrderItems(order.items),
        totalAmount: order.total,
        createdAt: order.createdAt,
        distance: null
    }));

    return res.status(200).json({
        success: true,
        data: [...formattedPickups, ...formattedOrders]
    });
});

/**
 * Get Seller Locations for Order
 * Returns all unique seller shop locations for items in this order
 */
export const getSellerLocationsForOrder = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    // Verify order exists and is assigned to this delivery boy
    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Pickup location saved when the order was placed (not the seller's current one)
    const sellerLocations = await getOrderPickupPoints(order);

    return res.status(200).json({
        success: true,
        data: sellerLocations
    });
});

/**
 * Send Delivery OTP
 * Generates and sends OTP to customer
 */
export const sendDeliveryOtp = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    if (order.status === 'Delivered') {
        return res.status(400).json({ success: false, message: "Order is already delivered" });
    }

    if (order.status !== 'Out for Delivery') {
        return res.status(400).json({ success: false, message: "Order must be picked up before sending delivery OTP" });
    }

    try {
        const result = await generateDeliveryOtp(id);
        
        // Mark as sent so it appears on the customer's screen
        order.deliveryOtpSent = true;
        await order.save();

        // Emit otp-sent event to delivery boy
        const io = (req.app as any).get("io");
        if (io) {
            io.to(`delivery-${deliveryId}`).emit('otp-sent', {
                orderId: id,
                orderNumber: order.orderNumber,
                message: 'Delivery OTP sent to customer',
            });

            // Emit otp-sent event to customer
            io.to(`order-${id}`).emit('otp-sent', {
                orderId: id,
                orderNumber: order.orderNumber,
                message: 'Your delivery partner is asking for the OTP',
            });
        }
        // The customer may not have the order page open
        sendNotification(
            "Customer",
            String(order.customer),
            "Your order has arrived",
            `Your delivery partner is asking for the delivery OTP of order #${order.orderNumber}. Open the order to see it.`,
            { type: "Order", link: `/orders/${id}`, priority: "High" }
        ).catch((err) => console.error("Error notifying customer about the delivery OTP:", err));

        return res.status(200).json({
            success: true,
            message: result.message
        });
    } catch (error: any) {
        return res.status(400).json({
            success: false,
            message: error.message || "Failed to send delivery OTP"
        });
    }
});

/**
 * Verify Delivery OTP and mark order as delivered
 */
export const verifyDeliveryOtpController = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { otp } = req.body;
    const deliveryId = req.user?.userId;

    if (!otp) {
        return res.status(400).json({ success: false, message: "OTP is required" });
    }

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    try {
        const previousStatus = order.status;
        const result = await verifyDeliveryOtp(id, otp);

        // Reload order to get updated status
        const updatedOrder = await Order.findById(id);
        await finishDelivery(req, updatedOrder, previousStatus);

        return res.status(200).json({
            success: true,
            message: result.message,
            data: withoutPickupOtps(updatedOrder)
        });
    } catch (error: any) {
        return res.status(400).json({
            success: false,
            message: error.message || "Failed to verify delivery OTP"
        });
    }
});

/**
 * Check Proximity to Seller
 * Checks if delivery boy is within 500m of a specific seller
 */
export const checkSellerProximity = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { sellerId, latitude, longitude } = req.body;
    const deliveryId = req.user?.userId;

    if (!sellerId || latitude === undefined || longitude === undefined) {
        return res.status(400).json({ success: false, message: "Seller ID, latitude, and longitude are required" });
    }

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Get seller location
    const seller = await getOrderPickupPoint(order, sellerId);
    if (!seller) {
        return res.status(404).json({ success: false, message: "Seller location not found" });
    }

    // Calculate distance using locationHelper
    const { calculateDistance } = await import('../../../utils/locationHelper');
    const distance = calculateDistance(
        latitude,
        longitude,
        seller.latitude,
        seller.longitude
    );

    const withinRange = distance <= 0.5; // 500m = 0.5km

    return res.status(200).json({
        success: true,
        data: {
            withinRange,
            distance: distance.toFixed(3), // in km
            distanceMeters: Math.round(distance * 1000), // in meters
            sellerName: seller.storeName
        }
    });
});

/**
 * Send Seller Pickup OTP
 * Generates OTP and sends to seller, plus emits socket event
 */
export const sendSellerPickupOtp = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { sellerId, latitude, longitude } = req.body;
    const deliveryId = req.user?.userId;

    if (!sellerId) {
        return res.status(400).json({ success: false, message: "Seller ID is required" });
    }

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Verify proximity if coordinates provided (Optional but recommended)
    if (latitude !== undefined && longitude !== undefined) {
        const seller = await getOrderPickupPoint(order, sellerId);
        if (seller) {
            const { calculateDistance } = await import('../../../utils/locationHelper');
            const distance = calculateDistance(
                latitude,
                longitude,
                seller.latitude,
                seller.longitude
            );
            if (distance > 0.5) {
                return res.status(400).json({ 
                    success: false, 
                    message: `You must be within 500m of the seller to request OTP. Distance: ${Math.round(distance * 1000)}m` 
                });
            }
        }
    }

    try {
        // Asking for the OTP also counts as arriving, in case GPS did not detect it
        const io = (req.app as any).get("io");
        const result = await requestPickupOtp(io, id, sellerId, deliveryId);

        return res.status(200).json(result);
    } catch (error: any) {
        return res.status(400).json({
            success: false,
            message: error.message || "Failed to send pickup OTP"
        });
    }
});

/**
 * Confirm Seller Pickup
 * Confirms pickup from a specific seller and updates order status
 */
export const confirmSellerPickup = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { sellerId, latitude, longitude, otp } = req.body;
    const deliveryId = req.user?.userId;

    if (!sellerId || latitude === undefined || longitude === undefined || !otp) {
        return res.status(400).json({ success: false, message: "Seller ID, location, and OTP are required" });
    }

    const order = await Order.findById(id).populate('items');
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Last chance to get the road distance rider pay is based on
    await ensureRoadDistance(order);

    // Verify proximity to seller
    const seller = await getOrderPickupPoint(order, sellerId);
    if (!seller) {
        return res.status(404).json({ success: false, message: "Seller location not found" });
    }

    const { calculateDistance } = await import('../../../utils/locationHelper');
    const distance = calculateDistance(
        latitude,
        longitude,
        seller.latitude,
        seller.longitude
    );

    if (distance > 0.5) { // 500m = 0.5km
        return res.status(400).json({
            success: false,
            message: `You must be within 500 meters of the seller to confirm pickup. Current distance: ${Math.round(distance * 1000)}m`
        });
    }

    // Verify OTP
    try {
        await verifySellerPickupOtp(id, sellerId, otp);
    } catch (otpError: any) {
        return res.status(400).json({
            success: false,
            message: otpError.message || "OTP verification failed"
        });
    }

    // Check if this seller is already picked up
    const existingPickup = order.sellerPickups?.find(
        (pickup: any) => pickup.seller.toString() === sellerId
    );

    if (existingPickup && existingPickup.pickedUpAt) {
        return res.status(400).json({
            success: false,
            message: "This seller has already been picked up"
        });
    }

    // Get all unique seller IDs from order items
    const orderItems = await OrderItem.find({ order: id });
    const allSellerIds = [...new Set(orderItems.map(item => item.seller.toString()))];

    // Initialize sellerPickups array if it doesn't exist
    if (!order.sellerPickups) {
        order.sellerPickups = [];
    }

    // Add or update pickup confirmation for this seller
    const pickupIndex = order.sellerPickups.findIndex(
        (pickup: any) => pickup.seller.toString() === sellerId
    );

    const pickedUpAt = new Date();
    const pickupData = {
        seller: sellerId,
        arrivedAt: existingPickup?.arrivedAt || pickedUpAt,
        pickedUpAt,
        pickedUpBy: deliveryId,
        latitude,
        longitude
    };

    if (pickupIndex >= 0) {
        order.sellerPickups[pickupIndex] = pickupData as any;
    } else {
        order.sellerPickups.push(pickupData as any);
    }

    // Check if all sellers have been picked up
    const pickedUpSellerIds = order.sellerPickups
        .filter((pickup: any) => pickup.pickedUpAt)
        .map((pickup: any) => pickup.seller.toString());

    const allPickedUp = allSellerIds.every(sellerId => pickedUpSellerIds.includes(sellerId));

    // If all sellers picked up, automatically change status to "Out for Delivery"
    if (allPickedUp && canChangeOrderStatus(order.status, 'Out for Delivery')) {
        order.status = 'Out for Delivery';
        order.deliveryBoyStatus = 'In Transit';
    }

    await order.save();

    // Emit socket event
    const io = (req.app as any).get("io");
    if (io) {
        io.to(`order-${id}`).emit('seller-pickup-confirmed', {
            orderId: id,
            orderNumber: order.orderNumber,
            sellerId,
            sellerName: seller.storeName,
            allPickedUp,
            newStatus: order.status
        });
        notifySellersOfOrderUpdate(io, order, 'PARCEL_PICKED_UP', sellerId);

        if (allPickedUp) {
            io.to(`delivery-${deliveryId}`).emit('all-sellers-picked-up', {
                orderId: id,
                orderNumber: order.orderNumber,
                message: 'All items picked up. Order is now Out for Delivery.'
            });
        }
    }

    return res.status(200).json({
        success: true,
        message: allPickedUp
            ? "All sellers picked up! Order status changed to Out for Delivery."
            : `Pickup confirmed from ${seller.storeName}`,
        data: {
            order: withoutPickupOtps(order),
            allPickedUp,
            pickedUpSellers: pickedUpSellerIds.length,
            totalSellers: allSellerIds.length
        }
    });
});

/**
 * Check Proximity to Customer
 * Checks if delivery boy is within 500m of customer delivery address
 */
export const checkCustomerProximity = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { latitude, longitude } = req.body;
    const deliveryId = req.user?.userId;

    if (latitude === undefined || longitude === undefined) {
        return res.status(400).json({ success: false, message: "Latitude and longitude are required" });
    }

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Get customer location from delivery address
    const customerLat = order.deliveryAddress?.latitude;
    const customerLng = order.deliveryAddress?.longitude;

    if (!customerLat || !customerLng) {
        return res.status(400).json({
            success: false,
            message: "Customer delivery address coordinates not available"
        });
    }

    // Calculate distance
    const { calculateDistance } = await import('../../../utils/locationHelper');
    const distance = calculateDistance(
        latitude,
        longitude,
        customerLat,
        customerLng
    );

    const withinRange = distance <= 0.5; // 500m = 0.5km

    return res.status(200).json({
        success: true,
        data: {
            withinRange,
            distance: distance.toFixed(3), // in km
            distanceMeters: Math.round(distance * 1000), // in meters
            customerName: order.customerName
        }
    });
});

const ORDER_QR_LIFETIME_MS = 20 * 60 * 1000;

/**
 * Create QR Payment: a UPI QR code the customer pays directly from any UPI app
 */
export const createQrPayment = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Lock Check: Ensure no other payment is "Paid"
    if (order.paymentStatus === "Paid" || order.qrPaymentStatus === "Paid") {
        return res.status(400).json({ success: false, message: "Payment already completed for this order" });
    }

    if (order.status !== 'Out for Delivery') {
        return res.status(400).json({ success: false, message: "QR payment can be generated only when the order is Out for Delivery" });
    }

    const {
        createRazorpayPaymentLink, fetchRazorpayPaymentLink, cancelRazorpayPaymentLink,
        createRazorpayQRCode, fetchRazorpayQRCode, closeRazorpayQRCode, checkOrderQrPayment
    } = await import('../../../services/paymentService');
    const amountPaise = Math.round(order.total * 100);

    // 1a. Reuse the active QR code if it's still payable for the same amount
    if (order.qrCodeId && order.qrPaymentStatus === 'Pending') {
        let existing: any;
        try {
            if (await checkOrderQrPayment(order, req.app.get("io"))) {
                return res.status(400).json({ success: false, message: "Payment already received for this order. Please refresh." });
            }
            existing = await fetchRazorpayQRCode(order.qrCodeId);
        } catch (error: any) {
            // The earlier QR may be paid; never ask the customer to pay again without knowing
            console.error(`[QR] Could not check ${order.qrCodeId}:`, error?.error?.description || error?.message);
            return res.status(502).json({ success: false, message: "Could not check the earlier QR right now. Please try again." });
        }
        if (existing.status === 'active'
            && existing.payment_amount === amountPaise
            && existing.close_by * 1000 > Date.now() + 60 * 1000) {
            return res.status(200).json({
                success: true,
                data: { imageUrl: existing.image_url, amount: order.total, expiresAt: new Date(existing.close_by * 1000) }
            });
        }
        await closeRazorpayQRCode(order.qrCodeId);
    }

    // 1b. Reuse the active link if it's still payable for the same amount (avoids multiple live QRs / double payment)
    if (order.qrPaymentLinkId && order.qrPaymentStatus === 'Pending') {
        try {
            const existing = await fetchRazorpayPaymentLink(order.qrPaymentLinkId);
            const stillValid = existing.status === 'created'
                && existing.amount === amountPaise
                && (!existing.expire_by || existing.expire_by * 1000 > Date.now() + 60 * 1000);
            if (stillValid) {
                return res.status(200).json({
                    success: true,
                    data: { qrString: existing.short_url, amount: order.total, expiresAt: new Date(existing.expire_by * 1000) }
                });
            }
            if (existing.status === 'paid') {
                return res.status(400).json({ success: false, message: "Payment already received for this order. Please refresh." });
            }
        } catch (e) {
            console.warn('[QR] Could not fetch existing payment link, creating a new one');
        }
        // Old link unusable -> make sure it can't be paid anymore
        await cancelRazorpayPaymentLink(order.qrPaymentLinkId);
    }

    // 2. Create the UPI QR code
    const expiresAt = new Date(Date.now() + ORDER_QR_LIFETIME_MS);
    const qrResult = await createRazorpayQRCode(
        order.total,
        `Payment for Order ${order.orderNumber}`,
        { orderId: id, type: 'ORDER_QR' },
        { name: 'VruMarket', closeBy: expiresAt }
    );
    if (qrResult.success) {
        const qr = qrResult.data as any;
        order.qrCodeId = qr.id;
        order.qrPaymentLinkId = undefined;
        order.qrPaymentStatus = 'Pending';
        order.qrExpiryAt = expiresAt;
        await order.save();
        return res.status(200).json({
            success: true,
            data: { imageUrl: qr.image_url, amount: order.total, expiresAt }
        });
    }

    // 3. Fallback when Razorpay can't make a QR code: Payment Link (Razorpay minimum expiry is 15 min; we use 20)
    const linkResult = await createRazorpayPaymentLink(
        id,
        '',
        order.total,
        `Payment for Order ${order.orderNumber}`,
        {
            name: order.customerName,
            contact: order.customerPhone,
            email: order.customerEmail
        }
    );

    if (!linkResult.success) {
        return res.status(400).json(linkResult);
    }

    // 4. Update Order with Payment Link details and Lock status
    const paymentLinkData = linkResult.data as any;
    order.qrPaymentLinkId = paymentLinkData.id;
    order.qrCodeId = undefined;
    order.qrPaymentStatus = 'Pending';
    order.qrExpiryAt = new Date(paymentLinkData.expire_by * 1000);
    await order.save();

    return res.status(200).json({
        success: true,
        data: {
            qrString: paymentLinkData.short_url,
            amount: order.total,
            expiresAt: order.qrExpiryAt
        }
    });
});

/**
 * Has the QR shown to the customer been paid? Asks Razorpay directly, so it works without the webhook.
 */
export const getQrPaymentStatus = asyncHandler(async (req: Request, res: Response) => {
    const order = await Order.findOne({ _id: req.params.id, deliveryBoy: req.user?.userId })
        .select('paymentStatus qrPaymentStatus qrCodeId');
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    let paid = order.paymentStatus === 'Paid' || order.qrPaymentStatus === 'Paid';
    if (!paid && order.qrPaymentStatus === 'Pending') {
        const { checkOrderQrPayment } = await import('../../../services/paymentService');
        try {
            paid = await checkOrderQrPayment(order, req.app.get("io"));
        } catch (error: any) {
            console.error(`[QR] Could not check ${order.qrCodeId}:`, error?.error?.description || error?.message);
            return res.status(502).json({ success: false, message: "Could not check the payment right now" });
        }
    }
    return res.status(200).json({ success: true, data: { paid } });
});

/**
 * Cash collected: complete the delivery with the customer's OTP
 */
export const markCashPaid = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    const order = await Order.findById(id);
    if (!order) {
        return res.status(404).json({ success: false, message: "Order not found" });
    }

    if (order.deliveryBoy?.toString() !== deliveryId) {
        return res.status(403).json({ success: false, message: "This order is not assigned to you" });
    }

    // Lock Check
    if (order.qrPaymentStatus === "Paid") {
        return res.status(400).json({ success: false, message: "Order already paid via Online QR" });
    }

    try {
        await checkDeliveryOtp(order, req.body?.otp);
    } catch (otpError: any) {
        return res.status(400).json({ success: false, message: otpError.message });
    }

    if (order.qrPaymentStatus === "Pending") {
        // We allow discarding an active QR payment in favor of cash.
        // Cancel it on Razorpay too so the customer can't also pay the old QR.
        const { cancelRazorpayPaymentLink, closeRazorpayQRCode, checkOrderQrPayment } = await import('../../../services/paymentService');
        if (order.qrCodeId) {
            await closeRazorpayQRCode(order.qrCodeId);
            // The customer may have just paid it; then the rider must not be charged for cash
            let paidByQr = false;
            try {
                paidByQr = await checkOrderQrPayment(order, req.app.get("io"));
            } catch (error: any) {
                // Don't hold up the delivery: the background job refunds a QR payment made as well as cash
                console.error(`[QR] Could not check ${order.qrCodeId}:`, error?.error?.description || error?.message);
            }
            if (paidByQr) {
                return res.status(400).json({
                    success: false,
                    message: "The customer already paid by QR. Don't take cash. Enter the OTP again to complete the delivery."
                });
            }
        }
        await cancelRazorpayPaymentLink(order.qrPaymentLinkId);
        order.qrPaymentStatus = "Cancelled";
    }

    const previousStatus = order.status;
    order.paymentStatus = "Paid";
    order.paidVia = "CASH";
    order.paymentMethod = "COD";

    markDeliveredWithOtp(order);
    await order.save();
    await finishDelivery(req, order, previousStatus);

    return res.status(200).json({
        success: true,
        message: "Cash collected. Order marked as delivered.",
        data: withoutPickupOtps(order)
    });
});

/**
 * Accept Return Pickup Request
 */
export const acceptReturnPickup = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    if (!deliveryId) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const io = (req.app as any).get("io");
    const result = await handleReturnPickupAcceptance(io, id, deliveryId);

    if (!result.success) {
        return res.status(400).json(result);
    }

    return res.status(200).json(result);
});

/**
 * Reject Return Pickup Request
 */
export const rejectReturnPickup = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const deliveryId = req.user?.userId;

    if (!deliveryId) {
        return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const io = (req.app as any).get("io");
    const result = await handleReturnPickupRejection(io, id, deliveryId);

    if (!result.success) {
        return res.status(400).json(result);
    }

    return res.status(200).json(result);
});

/**
 * Get Return Pickup Details for Rider
 */
export const getReturnPickupDetails = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const settings = await AppSettings.getSettings();
    const defaultPickupFee = settings?.returnPickupFee || 20;

    const returnReq = await Return.findById(id)
        .populate({
            path: 'order',
            select: 'orderNumber customerName customerPhone deliveryAddress'
        })
        .populate({
            path: 'orderItem',
            select: 'productName variation quantity price productImage seller',
            populate: {
                path: 'seller',
                select: 'sellerName storeName address mobile'
            }
        })
        .populate({
            path: 'customer',
            select: 'name phone email'
        });

    if (!returnReq) {
        return res.status(404).json({ success: false, message: "Return request not found" });
    }

    const responseData = returnReq.toObject();
    if (!responseData.returnPickupFee) {
        responseData.returnPickupFee = defaultPickupFee;
    }

    return res.status(200).json({
        success: true,
        data: responseData
    });
});

/** The rider's own return pickup with its OTPs, which must never be sent to the rider */
const findRiderReturn = (req: Request) =>
    Return.findOne({ _id: req.params.id, deliveryBoy: req.user?.userId })
        .select('+customerOtp +sellerOtp')
        .populate('orderItem', 'productName seller');

const RETURN_NOT_FOUND = { success: false, message: "This return pickup is not assigned to you" };
const OTP_RESEND_MS = 30 * 1000;

/** Seconds until a return OTP can be sent again */
const getResendWait = (sentAt?: Date) =>
    sentAt ? Math.max(0, Math.ceil((OTP_RESEND_MS - (Date.now() - new Date(sentAt).getTime())) / 1000)) : 0;

const isSameOtp = (saved: string | undefined, entered: unknown) => !!saved && saved === String(entered ?? '').trim();

/**
 * Send the customer the OTP that confirms the rider collected the product
 */
export const sendCustomerReturnOtp = asyncHandler(async (req: Request, res: Response) => {
    const returnReq = await findRiderReturn(req);
    if (!returnReq) return res.status(404).json(RETURN_NOT_FOUND);
    if (returnReq.customerOtpVerified) {
        return res.status(400).json({ success: false, message: "The product was already collected from the customer" });
    }
    const wait = getResendWait(returnReq.customerOtpSentAt);
    if (wait > 0) {
        return res.status(400).json({ success: false, message: `OTP already sent. You can send it again in ${wait}s` });
    }

    // Sending again repeats the same OTP, so an earlier notification stays valid
    if (!returnReq.customerOtp) returnReq.customerOtp = generateOTP(4);
    returnReq.customerOtpSentAt = new Date();
    await returnReq.save();

    // Everyone following the order gets this, so it doesn't contain the OTP
    const io = (req.app as any).get("io");
    io?.to(`order-${returnReq.order}`).emit('return-otp-sent', { returnId: String(returnReq._id) });

    const orderNumber = await findOrderNumber(returnReq.order);
    await sendNotification(
        "Customer",
        String(returnReq.customer),
        `Return pickup OTP: ${returnReq.customerOtp}`,
        `Share OTP ${returnReq.customerOtp} with the delivery partner when you hand over ${(returnReq.orderItem as any)?.productName || "the product"} (Order #${orderNumber}).`,
        { type: "Order", priority: "High", link: `/orders/${returnReq.order}` }
    ).catch((error) => console.error("Failed to notify customer of return OTP:", error));

    return res.status(200).json({ success: true, message: "OTP sent to the customer", data: {} });
});

/**
 * Verify Customer OTP & Capture QC Image
 */
export const verifyCustomerReturnOtp = asyncHandler(async (req: Request, res: Response) => {
    const { otp, qcStatus, qcNotes, riderImages } = req.body;

    const returnReq = await findRiderReturn(req);
    if (!returnReq) return res.status(404).json(RETURN_NOT_FOUND);
    if (returnReq.customerOtpVerified) {
        return res.status(400).json({ success: false, message: "The product was already collected from the customer" });
    }

    if (!isSameOtp(returnReq.customerOtp, otp)) {
        return res.status(400).json({ success: false, message: "Invalid Customer OTP" });
    }

    returnReq.customerOtpVerified = true;
    returnReq.productCustody = 'With Rider';
    returnReq.pickupStatus = 'Picked Up';
    if (qcStatus) returnReq.qcStatus = qcStatus;
    if (qcNotes) returnReq.qcNotes = qcNotes;
    if (riderImages && Array.isArray(riderImages)) {
        returnReq.riderImages = riderImages;
    }

    await returnReq.save();

    return res.status(200).json({
        success: true,
        message: "Customer OTP verified successfully. Product is now With Rider.",
        data: {}
    });
});

/**
 * Send the seller the OTP that confirms the rider brought the product back
 */
export const sendSellerReturnOtp = asyncHandler(async (req: Request, res: Response) => {
    const returnReq = await findRiderReturn(req);
    if (!returnReq) return res.status(404).json(RETURN_NOT_FOUND);
    if (!returnReq.customerOtpVerified) {
        return res.status(400).json({ success: false, message: "Collect the product from the customer first" });
    }
    if (returnReq.sellerOtpVerified) {
        return res.status(400).json({ success: false, message: "The product was already returned to the seller" });
    }
    const wait = getResendWait(returnReq.sellerOtpSentAt);
    if (wait > 0) {
        return res.status(400).json({ success: false, message: `OTP already sent. You can send it again in ${wait}s` });
    }

    if (!returnReq.sellerOtp) returnReq.sellerOtp = generateOTP(4);
    returnReq.sellerOtpSentAt = new Date();
    await returnReq.save();

    const orderNumber = await findOrderNumber(returnReq.order);
    await sendNotification(
        "Seller",
        String((returnReq.orderItem as any)?.seller),
        `Return handover OTP: ${returnReq.sellerOtp}`,
        `Share OTP ${returnReq.sellerOtp} with the delivery partner after you get back ${(returnReq.orderItem as any)?.productName || "the product"} (Order #${orderNumber}).`,
        { type: "Order", priority: "High", link: "/seller/return" }
    ).catch((error) => console.error("Failed to notify seller of return OTP:", error));

    return res.status(200).json({ success: true, message: "OTP sent to the seller", data: {} });
});

/**
 * Verify Seller Handover OTP & Complete Return Handover
 */
export const verifySellerReturnOtp = asyncHandler(async (req: Request, res: Response) => {
    const { otp } = req.body;

    const returnReq = await findRiderReturn(req);
    if (!returnReq) return res.status(404).json(RETURN_NOT_FOUND);
    if (returnReq.sellerOtpVerified) {
        return res.status(400).json({ success: false, message: "The product was already returned to the seller" });
    }

    if (!isSameOtp(returnReq.sellerOtp, otp)) {
        return res.status(400).json({ success: false, message: "Invalid Seller OTP" });
    }

    returnReq.sellerOtpVerified = true;
    returnReq.productCustody = 'With Seller';
    returnReq.pickupStatus = 'Returned to Seller';
    returnReq.status = 'Processing';

    // Process immediate Rider Payout & Seller Deduction
    if (!returnReq.riderPayoutProcessed) {
        let pickupFee = returnReq.returnPickupFee;
        if (!pickupFee || pickupFee <= 0) {
            const settings = await AppSettings.getSettings();
            pickupFee = settings?.returnPickupFee || 20; // Default fee if not set
        }

        const deliveryBoyId = returnReq.deliveryBoy;
        const sellerId = (returnReq.orderItem as any)?.seller;

        if (pickupFee > 0 && deliveryBoyId && sellerId) {
            const [delivery, seller] = await Promise.all([
                Delivery.findById(deliveryBoyId),
                Seller.findById(sellerId)
            ]);

            if (delivery && seller) {
                const orderNumber = await findOrderNumber(returnReq.order);
                // 1. Credit Delivery Boy
                delivery.balance += pickupFee;
                await delivery.save();

                await WalletTransaction.create({
                    userId: deliveryBoyId,
                    userType: 'DELIVERY_BOY',
                    amount: pickupFee,
                    type: 'Credit',
                    description: `Return pickup fee for Order #${orderNumber}`,
                    reference: `RET-DEL-${returnReq._id}-${Date.now()}`,
                    referenceType: 'Return',
                    referenceId: returnReq._id,
                    status: 'Completed'
                });

                // 2. Debit Seller
                seller.balance -= pickupFee;
                await seller.save();

                await WalletTransaction.create({
                    userId: sellerId,
                    userType: 'SELLER',
                    amount: pickupFee,
                    type: 'Debit',
                    description: `Return pickup fee deducted for Order #${orderNumber}`,
                    reference: `RET-SEL-${returnReq._id}-${Date.now()}`,
                    referenceType: 'Return',
                    referenceId: returnReq._id,
                    status: 'Completed'
                });

                returnReq.riderPayoutProcessed = true;
                // Kept, so a later change of the setting doesn't change what this return shows
                returnReq.returnPickupFee = pickupFee;

                await notifySellerOfReturnDebit({
                    sellerId: String(sellerId),
                    kind: "pickupFee",
                    amount: pickupFee,
                    orderNumber,
                    productName: (returnReq.orderItem as any)?.productName,
                    reason: returnReq.reason,
                });
            }
        }
    }

    await returnReq.save();

    return res.status(200).json({
        success: true,
        message: "Seller Handover OTP verified successfully. Product is now With Seller.",
        data: {}
    });
});
