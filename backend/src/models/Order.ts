
import mongoose, { Document, Schema } from "mongoose";

export interface IOrder extends Document {
  // Order Info
  orderNumber: string;
  orderDate: Date;

  // Customer Info
  customer: mongoose.Types.ObjectId;
  customerName: string;
  customerEmail: string;
  customerPhone: string;

  // Delivery Info
  deliveryAddress: {
    address: string;
    city: string;
    state?: string;
    pincode: string;
    landmark?: string;
    latitude?: number;
    longitude?: number;
  };

  // Order Items
  items: mongoose.Types.ObjectId[]; // References to OrderItem

  // Pricing
  subtotal: number;
  tax: number;
  shipping: number;
  platformFee: number;
  discount: number;
  couponCode?: string;
  couponUseReleased?: boolean;
  total: number;

  // Payment
  paymentMethod: string;
  paymentStatus: "Pending" | "Paid" | "Failed" | "Refunded";
  paymentId?: string;
  paidVia?: "CASH" | "ONLINE_QR";

  // QR / Online Payment via Delivery
  qrPaymentStatus?: "None" | "Pending" | "Paid" | "Failed" | "Cancelled";
  qrRazorpayOrderId?: string;
  qrPaymentLinkId?: string;
  qrCodeId?: string;
  qrExpiryAt?: Date;

  // Order Status
  status:
  | "Received"
  | "Accepted"
  | "Pending"
  | "Processed"
  | "Shipped"
  | "Out for Delivery"
  | "Delivered"
  | "Cancelled"
  | "Rejected"
  | "Returned";

  // Delivery Assignment
  deliveryBoy?: mongoose.Types.ObjectId;
  deliveryBoyStatus?:
  | "Assigned"
  | "Picked Up"
  | "In Transit"
  | "Delivered"
  | "Failed";
  assignedAt?: Date;
  assignedByAdmin?: boolean; // The admin chose the rider; false when the rider accepted an offer
  sellerAcceptedAt?: Date; // When the seller accepted; starts the rider offer window
  rejectedByDeliveryBoys?: mongoose.Types.ObjectId[]; // Riders who declined the offer

  // Tracking
  trackingNumber?: string;
  estimatedDeliveryDate?: Date;
  deliveredAt?: Date;

  // Delivery OTP
  deliveryOtp?: string;
  deliveryOtpExpiresAt?: Date;
  deliveryOtpVerified?: boolean;
  deliveryOtpSent?: boolean;
  invoiceEnabled?: boolean;
  deliveryDistanceKm?: number; // Store to customer
  deliveryDistanceSource?: "road" | "straight_line";

  // Seller Pickups (for multi-seller orders)
  sellerPickups?: Array<{
    seller: mongoose.Types.ObjectId;
    arrivedAt?: Date; // when the rider reached the store
    pickedUpAt?: Date;
    pickedUpBy?: mongoose.Types.ObjectId; // delivery boy who picked up
    latitude?: number; // location where pickup was confirmed
    longitude?: number;
    pickupOtp?: string;
    pickupOtpExpiresAt?: Date;
    pickupOtpLastSentAt?: Date;
    pickupOtpVerified?: boolean;
  }>;

  // Seller locations at the time the order was placed
  pickupLocations?: Array<{
    seller: mongoose.Types.ObjectId;
    storeName?: string;
    address?: string;
    city?: string;
    latitude: number;
    longitude: number;
  }>;

  // Rider search: 1 = priority radius, 2 = extended to the maximum radius
  riderOfferWave?: 1 | 2;
  riderOfferStartedAt?: Date; // When the current wave started

  // Set when admins were alerted that no rider took the order
  noRiderAlertAt?: Date;
  noRiderReason?: string;

  // Notes
  adminNotes?: string;
  customerNotes?: string;
  deliveryInstructions?: string;
  specialRequests?: string;

  // Cancellation/Return
  cancellationReason?: string;
  cancelledAt?: Date;
  cancelledBy?: mongoose.Types.ObjectId;

  // Parent/Child Orders for Multi-store checkout
  isParent?: boolean;
  parentOrder?: mongoose.Types.ObjectId;
  childOrders?: mongoose.Types.ObjectId[];

  // Manual Refund Tracking
  adminRefundStatus?: "Not Applicable" | "Pending" | "Refunded";
  adminRefundReference?: string;
  /** What was actually refunded; empty while pending */
  adminRefundAmount?: number;
  adminRefundedAt?: Date;
  adminRefundNotes?: string;
  /** Every Razorpay refund of this store order, also those that failed */
  gatewayRefunds?: {
    refundId: string;
    paymentId: string;
    amount: number;
    status: "pending" | "processed" | "failed";
    createdAt?: Date;
    updatedAt?: Date;
  }[];
  /** When the automatic refund was asked for, and when it was started */
  refundRequestedAt?: Date;
  refundClaimedAt?: Date;

  createdAt: Date;
  updatedAt: Date;
}

const OrderSchema = new Schema<IOrder>(
  {
    // Order Info
    orderNumber: {
      type: String,
      required: [true, "Order number is required"],
      unique: true, // Keep unique: true as it implies an index and ensures uniqueness
      trim: true,
    },
    orderDate: {
      type: Date,
      default: Date.now,
    },

    // Customer Info
    customer: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: [true, "Customer is required"],
    },
    customerName: {
      type: String,
      required: [true, "Customer name is required"],
      trim: true,
    },
    customerEmail: {
      type: String,
      required: false,
      default: "",
      trim: true,
    },
    customerPhone: {
      type: String,
      required: [true, "Customer phone is required"],
      trim: true,
    },

    // Delivery Info
    deliveryAddress: {
      address: {
        type: String,
        required: [true, "Delivery address is required"],
        trim: true,
      },
      city: {
        type: String,
        required: [true, "City is required"],
        trim: true,
      },
      state: {
        type: String,
        trim: true,
      },
      pincode: {
        type: String,
        required: [true, "Pincode is required"],
        trim: true,
      },
      landmark: {
        type: String,
        trim: true,
      },
      latitude: {
        type: Number,
      },
      longitude: {
        type: Number,
      },
    },

    // Order Items
    items: [
      {
        type: Schema.Types.ObjectId,
        ref: "OrderItem",
      },
    ],

    // Pricing
    subtotal: {
      type: Number,
      required: [true, "Subtotal is required"],
      min: [0, "Subtotal cannot be negative"],
    },
    tax: {
      type: Number,
      default: 0,
      min: [0, "Tax cannot be negative"],
    },
    shipping: {
      type: Number,
      default: 0,
      min: [0, "Shipping cannot be negative"],
    },
    platformFee: {
      type: Number,
      default: 0,
      min: [0, "Platform fee cannot be negative"],
    },
    discount: {
      type: Number,
      default: 0,
      min: [0, "Discount cannot be negative"],
    },
    couponCode: {
      type: String,
      trim: true,
    },
    // This order no longer counts as a use of its coupon (cancelled or never paid)
    couponUseReleased: {
      type: Boolean,
    },
    total: {
      type: Number,
      required: [true, "Total is required"],
      min: [0, "Total cannot be negative"],
    },

    // Payment
    paymentMethod: {
      type: String,
      required: [true, "Payment method is required"],
      trim: true,
    },
    paymentStatus: {
      type: String,
      enum: ["Pending", "Paid", "Failed", "Refunded"],
      default: "Pending",
    },
    paymentId: {
      type: String,
      trim: true,
    },
    paidVia: {
      type: String,
      enum: ["CASH", "ONLINE_QR"],
    },

    // QR / Online Payment via Delivery
    qrPaymentStatus: {
      type: String,
      enum: ["None", "Pending", "Paid", "Failed", "Cancelled"],
      default: "None",
    },
    qrRazorpayOrderId: {
      type: String,
      trim: true,
    },
    qrPaymentLinkId: {
      type: String,
      trim: true,
    },
    // Razorpay UPI QR code; the payment link above is only used when no QR code can be made
    qrCodeId: {
      type: String,
      trim: true,
    },
    qrExpiryAt: {
      type: Date,
    },

    // Order Status
    status: {
      type: String,
      enum: [
        "Received",
        "Accepted",
        "Pending",
        "Processed",
        "Shipped",
        "Out for Delivery",
        "Delivered",
        "Cancelled",
        "Rejected",
        "Returned",
      ],
      default: "Received",
    },

    // Delivery Assignment
    deliveryBoy: {
      type: Schema.Types.ObjectId,
      ref: "Delivery",
    },
    deliveryBoyStatus: {
      type: String,
      enum: ["Assigned", "Picked Up", "In Transit", "Delivered", "Failed"],
    },
    assignedAt: {
      type: Date,
    },
    assignedByAdmin: {
      type: Boolean,
    },
    sellerAcceptedAt: {
      type: Date,
    },
    rejectedByDeliveryBoys: {
      type: [{ type: Schema.Types.ObjectId, ref: "Delivery" }],
      default: [],
    },

    // Tracking
    trackingNumber: {
      type: String,
      trim: true,
    },
    estimatedDeliveryDate: {
      type: Date,
    },
    deliveredAt: {
      type: Date,
    },

    // Delivery OTP
    deliveryOtp: {
      type: String,
      trim: true,
    },
    deliveryOtpExpiresAt: {
      type: Date,
    },
    deliveryOtpVerified: {
      type: Boolean,
      default: false,
    },
    deliveryOtpSent: {
      type: Boolean,
      default: false,
    },
    invoiceEnabled: {
      type: Boolean,
      default: false,
    },
    deliveryDistanceKm: {
      type: Number,
    },
    deliveryDistanceSource: {
      type: String,
      enum: ["road", "straight_line"],
    },

    // Seller Pickups (for multi-seller orders)
    sellerPickups: [
      {
        seller: {
          type: Schema.Types.ObjectId,
          ref: "Seller",
          required: true,
        },
        arrivedAt: {
          type: Date,
        },
        pickedUpAt: {
          type: Date,
        },
        pickedUpBy: {
          type: Schema.Types.ObjectId,
          ref: "Delivery",
        },
        latitude: {
          type: Number,
        },
        longitude: {
          type: Number,
        },
        pickupOtp: {
          type: String,
          trim: true,
        },
        pickupOtpExpiresAt: {
          type: Date,
        },
        pickupOtpLastSentAt: {
          type: Date,
        },
        pickupOtpVerified: {
          type: Boolean,
          default: false,
        },
      },
    ],

    // Seller locations at the time the order was placed
    pickupLocations: [
      {
        _id: false,
        seller: { type: Schema.Types.ObjectId, ref: "Seller", required: true },
        storeName: { type: String },
        address: { type: String },
        city: { type: String },
        latitude: { type: Number, required: true },
        longitude: { type: Number, required: true },
      },
    ],

    // Rider search: 1 = priority radius, 2 = extended to the maximum radius
    riderOfferWave: { type: Number, enum: [1, 2] },
    riderOfferStartedAt: { type: Date },

    // Set when admins were alerted that no rider took the order
    noRiderAlertAt: { type: Date, index: true, sparse: true },
    noRiderReason: { type: String },

    // Notes
    adminNotes: {
      type: String,
      trim: true,
    },
    customerNotes: {
      type: String,
      trim: true,
    },
    deliveryInstructions: {
      type: String,
      trim: true,
    },
    specialRequests: {
      type: String,
      trim: true,
    },

    // Cancellation/Return
    cancellationReason: {
      type: String,
      trim: true,
    },
    cancelledAt: {
      type: Date,
    },
    cancelledBy: {
      type: Schema.Types.ObjectId,
      ref: "Admin",
    },

    // Parent/Child Orders for Multi-store checkout
    isParent: {
      type: Boolean,
      default: false,
    },
    parentOrder: {
      type: Schema.Types.ObjectId,
      ref: "Order",
    },
    childOrders: [
      {
        type: Schema.Types.ObjectId,
        ref: "Order",
      },
    ],

    // Manual Refund Tracking
    adminRefundStatus: {
      type: String,
      enum: ["Not Applicable", "Pending", "Refunded"],
      default: "Not Applicable",
    },
    adminRefundReference: {
      type: String,
      default: "",
    },
    adminRefundAmount: {
      type: Number,
    },
    adminRefundedAt: {
      type: Date,
    },
    adminRefundNotes: {
      type: String,
      default: "",
    },
    gatewayRefunds: [
      {
        _id: false,
        refundId: { type: String, required: true },
        paymentId: { type: String },
        amount: { type: Number, required: true },
        status: { type: String, enum: ["pending", "processed", "failed"], default: "pending" },
        createdAt: { type: Date },
        updatedAt: { type: Date },
      },
    ],
    refundRequestedAt: {
      type: Date,
    },
    refundClaimedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

// Generate order number before validation
OrderSchema.pre("validate", async function (this: IOrder, next) {
  if (!this.orderNumber) {
    const random8Digits = Math.floor(10000000 + Math.random() * 90000000).toString();
    this.orderNumber = `ORD-${random8Digits}`;
  }
  next();
});

// Pre-save hook to trigger manual refund tracking for online paid orders
OrderSchema.pre("save", function (next) {
  const order = this as any;
  const isCancelled = ["Cancelled", "Rejected", "Failed"].includes(order.status);
  // A store order can also be cancelled before the payment for all stores arrives
  if (isCancelled && (order.isModified("status") || order.isModified("paymentStatus"))) {
    // Part of the amount may have been refunded before; the rest is still due
    const isPartlyRefunded = order.adminRefundStatus === "Refunded" && order.adminRefundAmount < order.total - 0.05;
    if (order.paymentMethod === "Online" && order.paymentStatus === "Paid" && (order.adminRefundStatus === "Not Applicable" || isPartlyRefunded)) {
      order.adminRefundStatus = "Pending";
      order.adminRefundReference = "";
      order.adminRefundNotes = "";
      order.refundRequestedAt = new Date();
      order.refundClaimedAt = undefined;
      // Auto-refund via Razorpay runs after the save commits (see post-save hook)
      order.$locals.triggerAutoRefund = true;
    }
    order.$locals.takeBackEarnings = true;
  }
  next();
});

// After a paid online order is cancelled, refund it automatically through Razorpay.
// On failure the order stays "Pending" in the admin's Pending Refund list.
OrderSchema.post("save", function (doc: any) {
  if (!doc.$locals?.triggerAutoRefund) return;
  doc.$locals.triggerAutoRefund = false;
  const orderId = doc._id.toString();
  // Small delay so any surrounding transaction has committed
  setTimeout(() => {
    import("../services/paymentService")
      .then(({ autoRefundOrder }) => autoRefundOrder(orderId))
      .catch((err) => console.error("[AutoRefund] Failed to start auto refund:", err));
  }, 1500);
});

// The seller was credited (locked) when the order was paid; take that back once it is cancelled.
// The earnings release worker repeats this if it fails here.
OrderSchema.post("save", function (doc: any) {
  if (!doc.$locals?.takeBackEarnings) return;
  doc.$locals.takeBackEarnings = false;
  const orderId = doc._id.toString();
  // Small delay so any surrounding transaction has committed
  setTimeout(() => {
    import("../services/commissionService")
      .then(({ reverseCancelledOrderEarnings }) => reverseCancelledOrderEarnings(orderId))
      .catch((err) => console.error("[CancelledOrder] Failed to take back seller earnings:", err));
  }, 1500);
});

// Indexes for faster queries
OrderSchema.index({ customer: 1, orderDate: -1 });
OrderSchema.index({ status: 1 });
OrderSchema.index({ orderDate: -1 });
OrderSchema.index({ deliveryBoy: 1 });
OrderSchema.index({ paymentId: 1 }, { sparse: true });
OrderSchema.index({ qrExpiryAt: 1 }, { sparse: true });
OrderSchema.index({ "gatewayRefunds.refundId": 1 }, { sparse: true });

const Order = (mongoose.models.Order as mongoose.Model<IOrder>) || mongoose.model<IOrder>("Order", OrderSchema);

export default Order;
