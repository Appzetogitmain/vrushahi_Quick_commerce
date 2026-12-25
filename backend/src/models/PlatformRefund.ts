import mongoose, { Document, Schema } from "mongoose";

/** A refund that was deducted from the admin wallet balance, so that it is deducted only once */
export interface IPlatformRefund extends Document {
  /** The refund this is about: a Razorpay refund id, or the order or return the admin refunded */
  key: string;
  order: mongoose.Types.ObjectId;
  amount: number;
  /** Set when Razorpay reported the refund */
  gatewayKey?: string;
  /** Set when the admin recorded the refund */
  adminKey?: string;
  createdAt: Date;
  updatedAt: Date;
}

const PlatformRefundSchema = new Schema<IPlatformRefund>(
  {
    key: { type: String, required: true, unique: true },
    order: { type: Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    gatewayKey: { type: String },
    adminKey: { type: String },
  },
  { timestamps: true }
);

export default mongoose.model<IPlatformRefund>("PlatformRefund", PlatformRefundSchema);
