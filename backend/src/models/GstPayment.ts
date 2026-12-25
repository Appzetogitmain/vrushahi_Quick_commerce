import mongoose, { Document, Schema } from "mongoose";

/** GST a seller handed over to the admin. What is owed comes from the delivered order items. */
export interface IGstPayment extends Document {
  seller: mongoose.Types.ObjectId;
  amount: number;
  method: "Earnings" | "Cash" | "Razorpay";
  /** Razorpay payments start as Created and only count once they are Completed */
  status: "Created" | "Completed";
  razorpayOrderId?: string;
  razorpayPaymentId?: string;
  note?: string;
  recordedBy?: mongoose.Types.ObjectId; // admin who deducted or received it
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const GstPaymentSchema = new Schema<IGstPayment>(
  {
    seller: { type: Schema.Types.ObjectId, ref: "Seller", required: true },
    amount: { type: Number, required: true, min: [0.01, "Amount must be greater than 0"] },
    method: { type: String, enum: ["Earnings", "Cash", "Razorpay"], required: true },
    status: { type: String, enum: ["Created", "Completed"], required: true },
    razorpayOrderId: { type: String, unique: true, sparse: true },
    razorpayPaymentId: { type: String, unique: true, sparse: true },
    note: { type: String, trim: true, maxlength: 300 },
    recordedBy: { type: Schema.Types.ObjectId, ref: "Admin" },
    paidAt: { type: Date },
  },
  { timestamps: true }
);

GstPaymentSchema.index({ seller: 1, status: 1, createdAt: -1 });

export default mongoose.model<IGstPayment>("GstPayment", GstPaymentSchema);
