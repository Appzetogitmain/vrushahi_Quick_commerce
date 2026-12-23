import { Schema, model, Document, Types } from "mongoose";

/** A settlement QR (or payment link) shown to a rider, kept so its payment can be looked up in Razorpay */
export interface IRiderPayoutQr extends Document {
    deliveryBoy: Types.ObjectId;
    razorpayId: string;
    kind: "qr_code" | "payment_link";
    amount: number;
    imageUrl?: string;
    shortUrl?: string;
    status: "Open" | "Paid" | "Closed";
    paymentId?: string;
    expiresAt: Date;
    lastCheckedAt?: Date;
    createdAt: Date;
    updatedAt: Date;
}

const riderPayoutQrSchema = new Schema<IRiderPayoutQr>(
    {
        deliveryBoy: { type: Schema.Types.ObjectId, ref: "Delivery", required: true },
        razorpayId: { type: String, required: true, unique: true },
        kind: { type: String, enum: ["qr_code", "payment_link"], required: true },
        amount: { type: Number, required: true, min: 0 },
        imageUrl: String,
        shortUrl: String,
        status: { type: String, enum: ["Open", "Paid", "Closed"], default: "Open" },
        paymentId: String,
        expiresAt: { type: Date, required: true },
        lastCheckedAt: Date,
    },
    { timestamps: true }
);

riderPayoutQrSchema.index({ status: 1, lastCheckedAt: 1 });
riderPayoutQrSchema.index({ deliveryBoy: 1, status: 1 });

export default model<IRiderPayoutQr>("RiderPayoutQr", riderPayoutQrSchema);
