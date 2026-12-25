import mongoose, { Document, Schema } from "mongoose";

/** A refund that was deducted from the admin wallet balance, so that it is deducted only once */
export interface IPlatformRefund extends Document {
  /** The refund this is about: a Razorpay refund id, or the order or return the admin refunded */
  key: string;
  /** The store order that was refunded */
  order: mongoose.Types.ObjectId;
  /** The customer's whole order; the same as `order` when it had one store */
  mainOrder?: mongoose.Types.ObjectId;
  amount: number;
  /** Set when Razorpay reported the refund */
  gatewayKey?: string;
  /** Set when the admin recorded the refund */
  adminKey?: string;
  /** Set when the refund failed afterwards and was put back on the balance */
  reversedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PlatformRefundSchema = new Schema<IPlatformRefund>(
  {
    key: { type: String, required: true, unique: true },
    order: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    mainOrder: { type: Schema.Types.ObjectId, ref: "Order", index: true },
    amount: { type: Number, required: true, min: 0 },
    gatewayKey: { type: String },
    adminKey: { type: String },
    reversedAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.model<IPlatformRefund>("PlatformRefund", PlatformRefundSchema);
