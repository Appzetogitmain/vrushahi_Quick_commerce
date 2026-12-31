import { getEarningHolds } from "../../../services/earningHoldService";
import { releaseCouponUse } from "../../../services/couponService";
import { Request, Response } from "express";
import mongoose from "mongoose";
import { asyncHandler } from "../../../utils/asyncHandler";
import Order from "../../../models/Order";
import OrderItem from "../../../models/OrderItem";
import Product from "../../../models/Product";
import Category from "../../../models/Category";
import Delivery from "../../../models/Delivery";
import DeliveryAssignment from "../../../models/DeliveryAssignment";
import Return from "../../../models/Return";
import Commission from "../../../models/Commission";
import { getReturnCharges, notifySellerOfReturnDebit } from "../../../services/returnChargesService";
import { debitWallet, creditWallet } from "../../../services/walletManagementService";
import { deductRefundFromPlatformWallet } from "../../../services/platformRefundService";
import { getGatewayRefundedAmount, REFUND_LOCK, REFUND_LOCK_MS } from "../../../services/refundTrackingService";
import { processCustomerWalletTransaction } from "../../../services/walletService";
import { notifySellersOfOrderUpdate } from "../../../services/sellerNotificationService";
import { notifyDeliveryBoysOfReturnPickup, notifyReturnRiderChange } from "../../../services/returnNotificationService";
import { sendNotification, sendOrderStatusNotification } from "../../../services/notificationService";
import { getRiderJourney, resetPendingPickups } from "../../../services/riderTrackingService";
import { NO_RIDER } from "../../../services/noRiderAlertService";
import { dropOrderQrForCash } from "../../../services/paymentService";
import { processOrderStatusTransition } from "../../../services/orderService";
import { settleSellerDeliveredOrder } from "../../../services/commissionService";
import { ensureRoadDistance } from "../../../services/mapService";
import { getRidersNearOrder, isRiderNearPickup, withdrawRiderOffer } from "../../../services/orderNotificationService";
import AppSettings from "../../../models/AppSettings";
import { Server as SocketIOServer } from "socket.io";

import { decrypt } from "../../../utils/encryptionUtils";
import { findOrderNumber, getOrderNumber } from "../../../utils/orderNumber";
import { canChangeOrderStatus, getStatusChangeError, saveIfStatusIs } from "../../../utils/orderStatus";

/**
 * Adds `categoryNames` to each order: the categories of the products in it,
 * so the order lists can show them.
 */
const withCategoryNames = async (orders: any[]) => {
  const plainOrders = orders.map((order) => order.toJSON());
  const productIds = new Set<string>();
  for (const order of plainOrders) {
    for (const item of order.items || []) {
      if (item?.product) productIds.add(String(item.product));
    }
  }

  const products = await Product.find({ _id: { $in: [...productIds] } })
    .select("category")
    .populate("category", "name")
    .lean();
  const nameByProduct = new Map<string, string>();
  for (const product of products as any[]) {
    if (product.category?.name) {
      nameByProduct.set(String(product._id), product.category.name);
    }
  }

  return plainOrders.map((order) => {
    const names = (order.items || [])
      .map((item: any) => nameByProduct.get(String(item?.product)))
      .filter(Boolean);
    return { ...order, categoryNames: [...new Set(names)] };
  });
};

/** Limits of a day (YYYY-MM-DD) in India, so that the last day of a range is included */
const startOfIndiaDay = (day: string) => new Date(`${day}T00:00:00+05:30`);
const endOfIndiaDay = (day: string) => new Date(`${day}T23:59:59.999+05:30`);

/**
 * Get all orders with filters
 */
export const getAllOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      status,
      paymentStatus,
      seller,
      category,
      dateFrom,
      dateTo,
      search,
      sortBy = "orderDate",
      sortOrder = "desc",
      adminRefundStatus,
    } = req.query;

    const query: any = { isParent: { $ne: true } };

    if (status) query.status = status;
    if (paymentStatus) query.paymentStatus = paymentStatus;
    if (adminRefundStatus) query.adminRefundStatus = adminRefundStatus;
    if (dateFrom || dateTo) {
      query.orderDate = {};
      if (dateFrom) query.orderDate.$gte = startOfIndiaDay(dateFrom as string);
      if (dateTo) query.orderDate.$lte = endOfIndiaDay(dateTo as string);
    }
    if (search) {
      query.$or = [
        { orderNumber: { $regex: search as string, $options: "i" } },
        { customerName: { $regex: search as string, $options: "i" } },
        { customerEmail: { $regex: search as string, $options: "i" } },
        { customerPhone: { $regex: search as string, $options: "i" } },
        ...(adminRefundStatus
          ? [
              { adminRefundReference: { $regex: search as string, $options: "i" } },
              { "gatewayRefunds.refundId": { $regex: search as string, $options: "i" } },
            ]
          : []),
      ];
    }

    if (category && !mongoose.isValidObjectId(category)) {
      return res.status(400).json({
        success: false,
        message: "Invalid category",
      });
    }

    // Seller and category are known per order item, not on the order itself
    if (seller || category) {
      const itemQuery: any = {};
      if (seller) itemQuery.seller = seller;
      if (category) {
        // Products can also be filed under a category inside the chosen one
        const chosen = await Category.findById(category);
        const inside = chosen ? await chosen.getAllDescendants() : [];
        const categoryIds = [category, ...inside.map((c) => c._id)];
        itemQuery.product = {
          $in: await Product.find({ category: { $in: categoryIds } }).distinct("_id"),
        };
      }
      const orderIds = await OrderItem.find(itemQuery).distinct("order");
      query._id = { $in: orderIds };
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const sort: any = {};
    if (sortBy) {
      sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;
    }

    const [orders, total] = await Promise.all([
      Order.find(query)
        .populate("customer", "name email phone")
        .populate("deliveryBoy", "name mobile")
        // The refund list names the store and the main order of each refund
        .populate(
          adminRefundStatus
            ? [
                { path: "items", populate: { path: "seller", select: "storeName" } },
                { path: "parentOrder", select: "orderNumber" },
              ]
            : [{ path: "items" }]
        )
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments(query),
    ]);

    return res.status(200).json({
      success: true,
      message: "Orders fetched successfully",
      data: await withCategoryNames(orders),
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get order by ID
 */
export const getOrderById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const order = await Order.findById(id)
      .populate("customer", "name email phone bankDetails")
      .populate("deliveryBoy", "name mobile email")
      .populate("parentOrder", "orderNumber")
      .populate({
        path: "items",
        populate: [
          {
            path: "product",
            select: "productName mainImage variations pack weight size",
          },
          {
            path: "seller",
            select: "sellerName storeName",
          },
        ],
      })
      .populate("cancelledBy", "firstName lastName");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const commissions = await Commission.find({ order: id })
      .populate("seller", "sellerName storeName");
    const holds = await getEarningHolds(commissions);

    const orderObj = order.toObject();
    const customer = orderObj.customer as any;
    if (customer && customer.bankDetails) {
      customer.bankDetails = {
        accountName: decrypt(customer.bankDetails.accountName || ""),
        accountNumber: decrypt(customer.bankDetails.accountNumber || ""),
        bankName: decrypt(customer.bankDetails.bankName || ""),
        ifscCode: decrypt(customer.bankDetails.ifscCode || ""),
        upiId: decrypt(customer.bankDetails.upiId || ""),
      };
    }

    return res.status(200).json({
      success: true,
      message: "Order fetched successfully",
      data: {
        ...orderObj,
        commissions: commissions.map((c) => ({ ...c.toObject(), hold: holds.get(String(c._id)) || null })),
        riderJourney: await getRiderJourney(order),
      },
    });
  }
);

/**
 * Cancel an order, or mark it delivered when the delivery OTP could not be used.
 * Every other status is set automatically (seller accepts, rider's OTPs).
 */
export const updateOrderStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, cancellationReason, cashCollected } = req.body;
    const deliveryReason = String(req.body.deliveryReason || "").trim();

    if (status !== "Delivered" && status !== "Cancelled") {
      return res.status(400).json({
        success: false,
        message: "Admin can only cancel an order or mark it delivered. Other statuses update automatically.",
      });
    }
    const isDelivery = status === "Delivered";
    if (isDelivery && !deliveryReason) {
      return res.status(400).json({
        success: false,
        message: "Enter why this order is marked delivered without the OTP",
      });
    }

    const existingOrder = await Order.findById(id);
    if (!existingOrder) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }
    const previousStatus = existingOrder.status;

    if (!canChangeOrderStatus(previousStatus, status)) {
      return res.status(400).json({
        success: false,
        message: getStatusChangeError(previousStatus, status),
      });
    }
    const hasRider = !!existingOrder.deliveryBoy;
    if (isDelivery) {
      // A return already settled this order once
      if (previousStatus === "Returned") {
        return res.status(400).json({ success: false, message: "A returned order cannot be marked delivered" });
      }
      // Without a rider, only older orders the seller had sent out themselves
      if (!hasRider && !["Shipped", "Out for Delivery"].includes(previousStatus)) {
        return res.status(400).json({ success: false, message: "Assign a rider to this order first" });
      }

      if (hasRider && existingOrder.paymentMethod?.toUpperCase() === "COD" && existingOrder.paymentStatus !== "Paid") {
        // Settling adds this cash to what the rider owes, so it must really have been taken
        if (cashCollected !== true) {
          return res.status(400).json({
            success: false,
            message: "Confirm that the rider collected the cash for this order",
          });
        }
        if (await dropOrderQrForCash(existingOrder, req.app.get("io"))) {
          return res.status(409).json({
            success: false,
            message: "The customer already paid by QR, so the rider has no cash. Refresh and mark it delivered again.",
          });
        }
        existingOrder.paymentStatus = "Paid";
        existingOrder.paidVia = "CASH";
      }

      existingOrder.deliveredAt = new Date();
      existingOrder.invoiceEnabled = true;
      if (hasRider) existingOrder.deliveryBoyStatus = "Delivered";
      existingOrder.adminNotes = [existingOrder.adminNotes, `Marked delivered by admin: ${deliveryReason}`]
        .filter(Boolean)
        .join("\n");
    }

    existingOrder.status = status;

    if (status === "Cancelled") {
      existingOrder.cancelledAt = new Date();
      if (cancellationReason) existingOrder.cancellationReason = String(cancellationReason).trim();
      if (req.user?.userId) {
        existingOrder.cancelledBy = new mongoose.Types.ObjectId(req.user.userId);
      }
    }

    if (!(await saveIfStatusIs(existingOrder, previousStatus))) {
      return res.status(409).json({
        success: false,
        message: "Order was just updated. Please refresh and try again",
      });
    }

    const order = await Order.findById(id)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile")
      .populate("items");

    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (status === "Cancelled") {
      try {
        const { restoreProductStock } = require("../../../services/orderService");
        await restoreProductStock(order._id.toString());
      } catch (err) {
        console.error("Error restoring stock on admin cancellation:", err);
      }
      await releaseCouponUse(order._id).catch((err) => console.error("Error releasing coupon use:", err));
    }

    if (isDelivery) {
      try {
        // Same settlement as when the rider enters the delivery OTP
        if (hasRider) await processOrderStatusTransition(id, status, previousStatus);
        else await settleSellerDeliveredOrder(id);
      } catch (commErr) {
        console.error("Error settling order marked delivered by admin:", commErr);
      }
    }

    const io: SocketIOServer = req.app.get("io");
    if (io) {
      if (status === "Cancelled") withdrawRiderOffer(io, id);
      notifySellersOfOrderUpdate(io, order, "STATUS_UPDATE");
      if (isDelivery) {
        const event = { orderId: id, orderNumber: order.orderNumber };
        io.to(`order-${id}`).emit("order-delivered", { ...event, message: "Order has been delivered successfully" });
        if (existingOrder.deliveryBoy) {
          io.to(`delivery-${existingOrder.deliveryBoy}`).emit("order-delivered", { ...event, message: "Order marked delivered by Vrumarket" });
        }
      }
    }

    // Customer's open order page reloads itself
    (req.app.get("io") as SocketIOServer | undefined)
      ?.to(`order-${order._id}`)
      .emit("order-status-updated", { orderId: order._id.toString(), status });

    // Trigger customer notification for order status update
    if (order.customer) {
      try {
        const customerId = (order.customer as any)._id
          ? (order.customer as any)._id.toString()
          : order.customer.toString();

        sendOrderStatusNotification(
          order._id.toString(),
          customerId,
          status
        ).catch((err) => console.error(`Error notifying customer of admin status update (${status}):`, err));
      } catch (custErr) {
        console.error("Error dispatching customer notification from admin update:", custErr);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Order status updated successfully",
      data: order,
    });
  }
);

// Orders left without a rider for longer than this no longer ring in the admin panel
const NEEDS_RIDER_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Accepted orders no rider took. The admin panel rings while there are any.
 */
export const getOrdersNeedingRider = asyncHandler(
  async (_req: Request, res: Response) => {
    const orders = await Order.find({
      noRiderAlertAt: { $gte: new Date(Date.now() - NEEDS_RIDER_MAX_AGE_MS) },
      status: "Accepted",
      ...NO_RIDER,
    })
      .select("orderNumber noRiderReason noRiderAlertAt")
      .sort({ noRiderAlertAt: 1 })
      .limit(20)
      .lean();
    return res.status(200).json({
      success: true,
      message: "Orders needing a rider fetched successfully",
      data: orders,
    });
  }
);

// Furthest a rider can be from the store for the admin to assign them
const MANUAL_ASSIGN_RADIUS_KM = 25;

/**
 * Riders the admin can assign to an order
 */
export const getAssignableRiders = asyncHandler(
  async (req: Request, res: Response) => {
    const order = await Order.findById(req.params.id).select("pickupLocations").lean();
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    const result = await getRidersNearOrder(order, MANUAL_ASSIGN_RADIUS_KM);
    return res.status(200).json({
      success: true,
      data: { ...result, radiusKm: MANUAL_ASSIGN_RADIUS_KM },
    });
  }
);

/**
 * Assign delivery boy to order
 */
export const assignDeliveryBoy = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { deliveryBoyId } = req.body;

    if (!deliveryBoyId) {
      return res.status(400).json({
        success: false,
        message: "Delivery boy ID is required",
      });
    }

    // Verify delivery boy exists and is active
    const deliveryBoy = await Delivery.findById(deliveryBoyId);
    if (!deliveryBoy) {
      return res.status(404).json({
        success: false,
        message: "Delivery boy not found",
      });
    }

    if (deliveryBoy.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Delivery boy is not active",
      });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (["Delivered", "Cancelled", "Rejected", "Returned"].includes(order.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot assign a rider: the order is ${order.status}`,
      });
    }

    if (!(await isRiderNearPickup(order, String(deliveryBoyId), MANUAL_ASSIGN_RADIUS_KM))) {
      return res.status(400).json({
        success: false,
        message: `This rider is not within ${MANUAL_ASSIGN_RADIUS_KM} km of the store`,
      });
    }

    // Update order
    if (String(order.deliveryBoy || "") !== String(deliveryBoyId)) resetPendingPickups(order);
    order.deliveryBoy = deliveryBoyId as any;
    order.deliveryBoyStatus = "Assigned";
    order.assignedAt = new Date();
    order.assignedByAdmin = true;
    // Same as when a rider accepts: the rider app only lists "Processed" onwards
    if (order.status === "Accepted") order.status = "Processed";
    await order.save();
    await ensureRoadDistance(order);

    // Create or update delivery assignment
    await DeliveryAssignment.findOneAndUpdate(
      { order: id },
      {
        order: id,
        deliveryBoy: deliveryBoyId,
        assignedAt: new Date(),
        assignedBy: req.user?.userId,
        status: "Assigned",
      },
      { upsert: true, new: true }
    );

    const updatedOrder = await Order.findById(id)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile email")
      .populate("items");

    // Close the offer for other riders and tell the rider, customer and sellers
    const io: SocketIOServer = req.app.get("io");
    if (io) {
      withdrawRiderOffer(io, id, String(deliveryBoyId));
      io.to(`order-${id}`).emit("delivery-boy-accepted", {
        orderId: id,
        deliveryBoyId: String(deliveryBoyId),
        message: "A delivery partner has been assigned to your order.",
      });
      if (updatedOrder) notifySellersOfOrderUpdate(io, updatedOrder, "STATUS_UPDATE");
    }
    sendNotification(
      "Delivery",
      String(deliveryBoyId),
      "Order assigned by platform",
      `Order #${order.orderNumber} has been assigned to you by the platform.`,
      { type: "Order", link: `/delivery/orders/${id}`, priority: "High" }
    ).catch((err) => console.error("Error notifying rider of assignment:", err));

    return res.status(200).json({
      success: true,
      message: "Delivery boy assigned successfully",
      data: updatedOrder,
    });
  }
);

/**
 * Get orders by status
 */
export const getOrdersByStatus = asyncHandler(
  async (req: Request, res: Response) => {
    const { status } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const validStatuses = [
      "Received",
      "Pending",
      "Processed",
      "Shipped",
      "Out for Delivery",
      "Delivered",
      "Cancelled",
      "Rejected",
      "Returned",
    ];

    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [orders, total] = await Promise.all([
      Order.find({ status, isParent: { $ne: true } })
        .populate("customer", "name email phone")
        .populate("deliveryBoy", "name mobile")
        .populate("items")
        .sort({ orderDate: -1 })
        .skip(skip)
        .limit(parseInt(limit as string)),
      Order.countDocuments({ status, isParent: { $ne: true } }),
    ]);

    return res.status(200).json({
      success: true,
      message: `Orders with status ${status} fetched successfully`,
      data: await withCategoryNames(orders),
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get all return requests
 */
export const getReturnRequests = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 10,
      search = "",
      status,
      seller,
      dateFrom,
      dateTo,
      sortBy = "createdAt",
      sortOrder = "desc",
    } = req.query;

    const settings = await AppSettings.getSettings();
    const defaultPickupFee = settings?.returnPickupFee || 20;

    const query: any = {};

    // Status filter
    if (status && status !== "all") {
      query.status = status;
    }

    // Date filter
    if (dateFrom || dateTo) {
      query.createdAt = {};
      if (dateFrom) {
        query.createdAt.$gte = new Date(dateFrom as string);
      }
      if (dateTo) {
        query.createdAt.$lte = new Date(dateTo as string);
      }
    }

    // Search filter (complex because we need to search populated fields)
    // For now, simpler implementation - search by order ID or return reason or customer
    if (search) {
      // Find orders matching search first
      const orders = await Order.find({
        orderNumber: { $regex: search as string, $options: "i" },
      }).select("_id");
      const orderIds = orders.map((o) => o._id);

      query.$or = [
        { order: { $in: orderIds } },
        { reason: { $regex: search as string, $options: "i" } },
        { description: { $regex: search as string, $options: "i" } },
      ];
    }

    // Seller filter requires looking up order items
    if (seller && seller !== "all") {
      // Find order items for this seller
      const orderItems = await OrderItem.find({ seller }).select("_id");
      const orderItemIds = orderItems.map((oi) => oi._id);
      query.orderItem = { $in: orderItemIds };
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const sort: any = {};
    if (sortBy && sortBy !== "undefined") {
      sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;
    } else {
      sort.createdAt = -1;
    }

    const [requests, total] = await Promise.all([
      Return.find(query)
        .populate("order", "orderNumber")
        .populate("customer", "name email phone bankDetails")
        .populate("deliveryBoy", "name phone")
        .populate({
          path: "orderItem",
          populate: [
            { path: "product", select: "productName mainImage variations" },
            { path: "seller", select: "storeName sellerName balance" },
          ],
        })
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit as string)),
      Return.countDocuments(query),
    ]);

    const charges = await getReturnCharges(requests);

    // Transform logic to match frontend expectations if necessary
    // AdminReturnRequest.tsx expects: _id, orderItemId, userName, productName, variant, price, quantity, total, status, requestedAt
    // It seems flattened. Let's send structured data and let frontend handle it, or flatten it here.
    // The frontend uses "request.orderItemId", "request.userName", "request.productName" etc.
    // This implies a flattened structure.

    const transformedRequests = requests.map((req: any) => {
      const custObj = req.customer && typeof req.customer.toObject === "function" ? req.customer.toObject({ getters: true }) : req.customer;
      const bankDetails = custObj?.bankDetails ? {
        accountName: decrypt(custObj.bankDetails.accountName || ""),
        accountNumber: decrypt(custObj.bankDetails.accountNumber || ""),
        bankName: decrypt(custObj.bankDetails.bankName || ""),
        ifscCode: decrypt(custObj.bankDetails.ifscCode || ""),
        upiId: decrypt(custObj.bankDetails.upiId || ""),
      } : null;

      const orderItem = req.orderItem;
      const product = orderItem?.product;
      let productImage = orderItem?.productImage || product?.mainImage || "";
      let variantText = orderItem?.variation || "-";

      if (product && product.variations && Array.isArray(product.variations)) {
        const matchingVar = product.variations.find((v: any) => v._id?.toString() === orderItem?.variation || v.id === orderItem?.variation);
        if (matchingVar) {
          variantText = `${matchingVar.name ? matchingVar.name + ': ' : ''}${matchingVar.value || matchingVar.name || orderItem?.variation}`;
          if (matchingVar.image && matchingVar.image.trim() !== "") {
            productImage = matchingVar.image;
          }
        } else if ((!productImage || productImage.trim() === "") && product.variations.length > 0 && product.variations[0]?.image) {
          productImage = product.variations[0].image;
        }
      }

      return {
        _id: req._id,
        orderId: req.order?._id,
        orderNumber: req.order ? getOrderNumber(req.order) : undefined,
        orderItemId: req.orderItem?._id, // Frontend displays this
        userId: req.customer?._id,
        userName: req.customer?.name || "Unknown",
        // product info from orderItem
        productId: req.orderItem?.product?._id,
        productName: req.orderItem?.productName || "Unknown Product",
        variant: variantText,
        productImage,
        price: req.orderItem?.unitPrice || 0,
        quantity: req.quantity,
        total: req.quantity * (req.orderItem?.unitPrice || 0),
        reason: req.reason,
        status: req.status,
        requestedAt: req.createdAt,
        processedAt: req.processedAt,
        description: req.description || "",
        images: req.images || [],
        refundMethod: req.refundMethod || "Wallet",
        customerEmail: req.customer?.email || "Unknown Email",
        customerPhone: req.customer?.phone || req.order?.customerPhone || "Unknown Phone",
        bankDetails,
        productCustody: req.productCustody || "With Customer",
        pickupStatus: req.pickupStatus || "Pending",
        qcStatus: req.qcStatus || "Pending",
        qcNotes: req.qcNotes || "",
        riderImages: req.riderImages || [],
        customerOtpVerified: req.customerOtpVerified || false,
        sellerOtpVerified: req.sellerOtpVerified || false,
        deliveryBoyName: req.deliveryBoy ? req.deliveryBoy.name : "Not Assigned",
        assignedAt: req.assignedAt,
        noRiderReason: req.pickupStatus === "Unassigned" ? req.noRiderReason : undefined,
        returnPickupFee: req.returnPickupFee || defaultPickupFee,
        riderPayoutProcessed: req.riderPayoutProcessed || false,
        sellerName: orderItem?.seller?.storeName || orderItem?.seller?.sellerName || "Unknown",
        sellerBalance: orderItem?.seller?.balance ?? 0,
        sellerCharges: charges.get(String(req._id)),
      };
    });

    return res.status(200).json({
      success: true,
      message: "Return requests fetched successfully",
      data: transformedRequests,
      pagination: {
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        total,
        pages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  }
);

/**
 * Get return request by ID
 */
export const getReturnRequestById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const returnRequest = await Return.findById(id)
      .populate("order")
      .populate("customer", "name email phone bankDetails")
      .populate({
        path: "orderItem",
        populate: [
          { path: "product", select: "productName mainImage" },
          { path: "seller", select: "sellerName storeName" },
        ],
      })
      .populate("processedBy", "firstName lastName");

    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const retObj = returnRequest.toObject({ getters: true });
    const customer = retObj.customer as any;
    if (customer?.bankDetails) {
      customer.bankDetails = {
        accountName: decrypt(customer.bankDetails.accountName || ""),
        accountNumber: decrypt(customer.bankDetails.accountNumber || ""),
        bankName: decrypt(customer.bankDetails.bankName || ""),
        ifscCode: decrypt(customer.bankDetails.ifscCode || ""),
        upiId: decrypt(customer.bankDetails.upiId || ""),
      };
    }

    return res.status(200).json({
      success: true,
      message: "Return request details fetched successfully",
      data: retObj,
    });
  }
);

/**
 * Process return request (Update)
 */
export const processReturnRequest = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { status, rejectionReason, refundAmount, adminNotes, refundReference } = req.body;

    const validStatuses = ["Approved", "Rejected", "Processing", "Completed"];
    if (status && !validStatuses.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${validStatuses.join(", ")}`,
      });
    }

    const returnRequest = await Return.findById(id);
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const updateData: any = {
      processedBy: req.user?.userId,
      processedAt: new Date(),
    };

    if (status) updateData.status = status;

    // Handle rejection reason (frontend sends 'adminNotes' for rejection reason)
    if (status === "Rejected") {
      if (rejectionReason) updateData.rejectionReason = rejectionReason;
      else if (adminNotes) updateData.rejectionReason = adminNotes;
    }

    if (status === "Approved" && refundAmount) {
      updateData.refundAmount = refundAmount;
    }

    if (status === "Completed") {
      updateData.refundStatus = "Refunded";
      updateData.refundedAt = new Date();
      if (refundReference) updateData.refundReference = refundReference;
    }

    const updatedReturn = await Return.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    })
      .populate("order")
      .populate("orderItem")
      .populate("customer", "name email phone");

    if (status === "Approved" || status === "Completed") {
      await OrderItem.findByIdAndUpdate(returnRequest.orderItem, { status: "Returned" });

      if (status === "Approved") {
        try {
          const io: SocketIOServer = req.app.get("io");
          if (io) {
            notifyDeliveryBoysOfReturnPickup(io, updatedReturn);
          }
        } catch (ioErr) {
          console.error("Error triggering return pickup broadcast:", ioErr);
        }
      }

      // Perform transactional wallet reversal and user refund when return is Completed
      if (status === "Completed") {
        const commission = await Commission.findOne({ orderItem: returnRequest.orderItem, type: "SELLER" });
        if (commission && commission.releaseStatus !== "Reversed") {
          const dbSession = await mongoose.startSession();
          dbSession.startTransaction();

          try {
            if (!commission.seller) {
              throw new Error("Commission has no associated seller");
            }
            const sellerId = commission.seller.toString();
            const netEarning = Math.round((commission.orderAmount - commission.commissionAmount) * 100) / 100;

            console.log(`[processReturnRequest] Reversing Commission ${commission._id} of ₹${netEarning} for Seller ${sellerId}. Release status: ${commission.releaseStatus}`);

            const isLocked = commission.releaseStatus === "Locked";

            // Debit the seller's wallet with the correct parameters (using our updated debitWallet which supports locked balances!)
            await debitWallet(
              sellerId,
              "SELLER",
              netEarning,
              `Reversal for returned item in Order #${await findOrderNumber(returnRequest.order)}`,
              returnRequest.order.toString(),
              dbSession,
              isLocked,
              true,
              "Return",
              commission._id.toString()
            );

            // Set commission status to Reversed
            commission.releaseStatus = "Reversed";
            await commission.save({ session: dbSession });

            // If customer refund method is Wallet, credit customer's wallet using the dedicated service
            const refundMethod = returnRequest.refundMethod || "Wallet";
            if (refundMethod === "Wallet") {
              const customerId = returnRequest.customer.toString();
              const finalRefundAmount = refundAmount || commission.orderAmount;

              await processCustomerWalletTransaction(
                customerId,
                finalRefundAmount,
                "credit",
                `Refund for returned item in Order #${await findOrderNumber(returnRequest.order)}`,
                dbSession
              );
              console.log(`[processReturnRequest] Refunded ₹${finalRefundAmount} to Customer ${customerId}'s wallet.`);
            }

            await dbSession.commitTransaction();
            console.log(`[processReturnRequest] Reversal and refund completed successfully for Return ${id}`);
            await notifySellerOfReturnDebit({
              sellerId,
              kind: "sale",
              amount: netEarning,
              orderNumber: await findOrderNumber(returnRequest.order),
              productName: (updatedReturn?.orderItem as any)?.productName,
              reason: returnRequest.reason,
            });
          } catch (err) {
            await dbSession.abortTransaction();
            console.error(`[processReturnRequest] Error during transactional wallet reversal/refund:`, err);
            throw err;
          } finally {
            dbSession.endSession();
          }
        }

        // What the return list shows as the refund, unless the admin entered another amount
        const item: any = updatedReturn?.orderItem;
        const refunded =
          refundAmount ||
          (returnRequest.refundMethod === "Wallet" || !returnRequest.refundMethod
            ? commission?.orderAmount
            : returnRequest.refundAmount) ||
          (returnRequest.quantity || 1) * (item?.unitPrice || 0);
        // Kept for the customer's spending total
        await Return.updateOne({ _id: id }, { $set: { refundAmount: refunded } });
        await deductRefundFromPlatformWallet({
          orderId: String(returnRequest.order),
          amount: refunded,
          source: "admin",
          key: `return:${id}`,
        }).catch((err) => console.error(`Refund of return ${id} not deducted from the admin wallet:`, err));
      }
    } else if (status === "Rejected") {
      await OrderItem.findByIdAndUpdate(returnRequest.orderItem, { status: "Delivered" });
    }

    if ((status === "Completed" || status === "Rejected") && updatedReturn?.deliveryBoy && !updatedReturn.riderPayoutProcessed) {
      try {
        const settings = await AppSettings.getSettings();
        const pickupFee = settings.returnPickupFee || 20;
        const commission = await Commission.findOne({ orderItem: returnRequest.orderItem, type: "SELLER" });
        if (commission && commission.seller) {
          const sellerIdStr = commission.seller.toString();
          const deliveryBoyIdStr = updatedReturn.deliveryBoy.toString();

          // Debit Seller
          await debitWallet(
            sellerIdStr,
            "SELLER",
            pickupFee,
            `Return Pickup Fee for Order #${await findOrderNumber(updatedReturn.order)}`,
            (updatedReturn.order as any)?._id?.toString() || updatedReturn.order.toString(),
            undefined,
            false,
            true,
            "Return",
            updatedReturn._id.toString()
          );

          // Credit Rider
          await creditWallet(
            deliveryBoyIdStr,
            "DELIVERY_BOY",
            pickupFee,
            `Return Pickup Payout for Order #${await findOrderNumber(updatedReturn.order)}`,
            (updatedReturn.order as any)?._id?.toString() || updatedReturn.order.toString(),
            undefined,
            undefined,
            false,
            false,
            undefined,
            "Return",
            updatedReturn._id.toString()
          );

          updatedReturn.returnPickupFee = pickupFee;
          updatedReturn.riderPayoutProcessed = true;
          await updatedReturn.save();
          await notifySellerOfReturnDebit({
            sellerId: sellerIdStr,
            kind: "pickupFee",
            amount: pickupFee,
            orderNumber: await findOrderNumber(updatedReturn.order),
            productName: (updatedReturn.orderItem as any)?.productName,
            reason: updatedReturn.reason,
          });
          console.log(`[processReturnRequest] Processed Return Pickup Fee of ₹${pickupFee} (Debited Seller ${sellerIdStr}, Credited Rider ${deliveryBoyIdStr})`);
        }
      } catch (feeErr) {
        console.error("[processReturnRequest] Error processing return pickup fee:", feeErr);
      }
    }

    return res.status(200).json({
      success: true,
      message: `Return request ${status ? status.toLowerCase() : "updated"
        } successfully`,
      data: updatedReturn,
    });
  }
);

/**
 * Export orders to CSV
 */
export const exportOrders = asyncHandler(
  async (req: Request, res: Response) => {
    const { status, dateFrom, dateTo } = req.query;

    const query: any = { isParent: { $ne: true } };
    if (status) query.status = status;
    if (dateFrom || dateTo) {
      query.orderDate = {};
      if (dateFrom) query.orderDate.$gte = startOfIndiaDay(dateFrom as string);
      if (dateTo) query.orderDate.$lte = endOfIndiaDay(dateTo as string);
    }

    const orders = await Order.find(query)
      .populate("customer", "name email phone")
      .populate("deliveryBoy", "name mobile")
      .sort({ orderDate: -1 })
      .lean();

    // Convert to CSV format
    const csvHeaders = [
      "Order Number",
      "Customer Name",
      "Customer Email",
      "Customer Phone",
      "Order Date",
      "Status",
      "Payment Status",
      "Total Amount",
      "Delivery Address",
      "Delivery Boy",
    ];

    const csvRows = orders.map((order) => [
      order.orderNumber,
      order.customerName,
      order.customerEmail,
      order.customerPhone,
      order.orderDate.toISOString(),
      order.status,
      order.paymentStatus,
      order.total.toString(),
      `${order.deliveryAddress.address}, ${order.deliveryAddress.city} - ${order.deliveryAddress.pincode}`,
      order.deliveryBoy ? (order.deliveryBoy as any).name : "Not Assigned",
    ]);

    const csvContent = [
      csvHeaders.join(","),
      ...csvRows.map((row) => row.map((cell) => `"${cell}"`).join(",")),
    ].join("\n");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=orders_${Date.now()}.csv`
    );
    res.send(csvContent);
  }
);

/** Why a rider can't be assigned to a return, or null when they are near its store */
const getReturnRiderError = async (returnRequest: any, riderId: string): Promise<string | null> => {
  const order = await Order.findById(returnRequest.order).select("pickupLocations").lean();
  return order && (await isRiderNearPickup(order, riderId, MANUAL_ASSIGN_RADIUS_KM))
    ? null
    : `This rider is not within ${MANUAL_ASSIGN_RADIUS_KM} km of the store`;
};

/**
 * Riders the admin can assign to a return pickup
 */
export const getAssignableReturnRiders = asyncHandler(
  async (req: Request, res: Response) => {
    const returnRequest = await Return.findById(req.params.id).select("order").lean();
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const order = await Order.findById(returnRequest.order).select("pickupLocations").lean();
    const result = order
      ? await getRidersNearOrder(order, MANUAL_ASSIGN_RADIUS_KM)
      : { hasStoreLocation: false, riders: [] };
    return res.status(200).json({
      success: true,
      data: { ...result, radiusKm: MANUAL_ASSIGN_RADIUS_KM },
    });
  }
);

/**
 * Assign delivery boy to a return request manually
 */
export const assignDeliveryBoyToReturn = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { deliveryBoyId } = req.body;

    if (!deliveryBoyId) {
      return res.status(400).json({
        success: false,
        message: "Delivery boy ID is required",
      });
    }

    const deliveryBoy = await Delivery.findById(deliveryBoyId);
    if (!deliveryBoy || deliveryBoy.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Delivery boy not found or not active",
      });
    }

    const returnRequest = await Return.findById(id);
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    const riderError = await getReturnRiderError(returnRequest, String(deliveryBoyId));
    if (riderError) {
      return res.status(400).json({
        success: false,
        message: riderError,
      });
    }

    const previousRiderId = returnRequest.deliveryBoy?.toString();
    returnRequest.deliveryBoy = deliveryBoyId as any;
    returnRequest.pickupStatus = "Assigned";
    returnRequest.assignedAt = new Date();
    await returnRequest.save();
    notifyReturnRiderChange(req.app.get("io"), returnRequest, previousRiderId);

    return res.status(200).json({
      success: true,
      message: "Delivery boy assigned to return request successfully",
      data: returnRequest,
    });
  }
);

/**
 * Reassign delivery boy to a return request
 */
export const reassignDeliveryBoyToReturn = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { deliveryBoyId } = req.body;

    if (!deliveryBoyId) {
      return res.status(400).json({
        success: false,
        message: "New delivery boy ID is required",
      });
    }

    const deliveryBoy = await Delivery.findById(deliveryBoyId);
    if (!deliveryBoy || deliveryBoy.status !== "Active") {
      return res.status(400).json({
        success: false,
        message: "Delivery boy not found or not active",
      });
    }

    const returnRequest = await Return.findById(id);
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    // Constraint: Reassignment is only allowed BEFORE the rider collects the item from the customer.
    if (returnRequest.pickupStatus === "Picked Up" || returnRequest.pickupStatus === "Returned to Seller" || returnRequest.pickupStatus === "QC Failed") {
      return res.status(400).json({
        success: false,
        message: "Cannot reassign rider after the item has been collected from the customer",
      });
    }

    const riderError = await getReturnRiderError(returnRequest, String(deliveryBoyId));
    if (riderError) {
      return res.status(400).json({
        success: false,
        message: riderError,
      });
    }

    const previousRiderId = returnRequest.deliveryBoy?.toString();
    returnRequest.deliveryBoy = deliveryBoyId as any;
    returnRequest.pickupStatus = "Assigned";
    returnRequest.assignedAt = new Date();
    await returnRequest.save();
    notifyReturnRiderChange(req.app.get("io"), returnRequest, previousRiderId);

    return res.status(200).json({
      success: true,
      message: "Rider reassigned successfully. Previous rider will not be paid for this return.",
      data: returnRequest,
    });
  }
);

/**
 * Re-broadcast return pickup to nearby delivery boys
 */
export const rebroadcastReturnPickup = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const returnRequest = await Return.findById(id);
    if (!returnRequest) {
      return res.status(404).json({
        success: false,
        message: "Return request not found",
      });
    }

    if (returnRequest.status !== "Approved") {
      return res.status(400).json({
        success: false,
        message: "Only approved return requests can be broadcasted",
      });
    }

    const previousRiderId = returnRequest.deliveryBoy?.toString();
    returnRequest.pickupStatus = "Pending";
    returnRequest.deliveryBoy = undefined;
    await returnRequest.save();

    const io: SocketIOServer = req.app.get("io");
    notifyReturnRiderChange(io, returnRequest, previousRiderId);
    if (io) {
      notifyDeliveryBoysOfReturnPickup(io, returnRequest);
    }

    return res.status(200).json({
      success: true,
      message: "Return pickup re-broadcasted successfully",
      data: returnRequest,
    });
  }
);

/**
 * Process manual refund for an order
 */
export const processRefund = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const { refundReference, refundNotes } = req.body;

    if (!refundReference) {
      return res.status(400).json({
        success: false,
        message: "Refund reference is required",
      });
    }

    const order = await Order.findById(id);
    if (!order) {
      return res.status(404).json({
        success: false,
        message: "Order not found",
      });
    }

    if (order.adminRefundStatus !== "Pending") {
      return res.status(400).json({
        success: false,
        message: `Refund cannot be processed. Current refund status: ${order.adminRefundStatus}`,
      });
    }

    const reference = String(refundReference).trim();
    // All stores of an order share one payment, so check that this refund isn't another store's
    const usedBy = reference.startsWith("rfnd_")
      ? await Order.findOne({
          _id: { $ne: order._id },
          $or: [{ adminRefundReference: reference }, { "gatewayRefunds.refundId": reference }],
        }).select("orderNumber")
      : null;
    if (usedBy) {
      return res.status(400).json({
        success: false,
        message: `Refund ${reference} belongs to order ${usedBy.orderNumber}`,
      });
    }

    // Part of the amount may have gone back through Razorpay before
    const amount = order.total - getGatewayRefundedAmount(order);
    const refunded = await Order.findOneAndUpdate(
      {
        _id: order._id,
        adminRefundStatus: "Pending",
        updatedAt: order.updatedAt,
        // Not while the automatic refund is being sent
        $or: [
          { adminRefundReference: { $ne: REFUND_LOCK } },
          { refundClaimedAt: { $exists: false } },
          { refundClaimedAt: { $lt: new Date(Date.now() - REFUND_LOCK_MS) } },
        ],
      },
      {
        $set: {
          adminRefundStatus: "Refunded",
          paymentStatus: "Refunded",
          adminRefundReference: reference,
          adminRefundAmount: order.total,
          adminRefundNotes: refundNotes || "",
          adminRefundedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!refunded) {
      return res.status(409).json({
        success: false,
        message: "This order's automatic refund is in progress or its refund just changed. Reload the page before trying again.",
      });
    }

    await deductRefundFromPlatformWallet({
      orderId: String(order._id),
      amount,
      source: "admin",
      key: `order:${order._id}`,
    }).catch((err) => console.error(`Refund of order ${order._id} not deducted from the admin wallet:`, err));

    return res.status(200).json({
      success: true,
      message: "Order refund processed successfully",
      data: refunded,
    });
  }
);
