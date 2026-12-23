import RiderPayoutQr, { IRiderPayoutQr } from "../models/RiderPayoutQr";
import { closeRazorpayQRCode, cancelRazorpayPaymentLink, fetchPayoutPayments } from "./paymentService";
import { settleRiderPayout } from "./riderPayoutService";

const MINUTE = 60 * 1000;
/** A payment started just before the QR expired can still arrive a little later */
const LATE_PAYMENT_WINDOW = 15 * MINUTE;
/** The background job stops looking this long after a QR expired */
const GIVE_UP_AFTER = 3 * 24 * 60 * MINUTE;
/** Don't show a QR again when it is about to expire */
const MIN_TIME_LEFT = 10 * MINUTE;

/**
 * Ask Razorpay whether a settlement QR was paid, and settle it if so.
 * Works without the webhook. When the webhook also arrives, settleRiderPayout
 * counts the payment once.
 */
export const checkPayoutQr = async (qr: IRiderPayoutQr, io?: any): Promise<IRiderPayoutQr["status"]> => {
    if (qr.status === "Paid") return qr.status;

    const checkedAt = new Date();
    await RiderPayoutQr.updateOne({ _id: qr._id }, { $set: { lastCheckedAt: checkedAt } });

    const payments = await fetchPayoutPayments(qr.razorpayId, qr.kind);
    for (const payment of payments) {
        const result = await settleRiderPayout({
            deliveryBoyId: String(qr.deliveryBoy),
            amount: payment.amount / 100,
            paymentId: payment.id,
            remark: "Razorpay QR payout",
        });
        if (io && !result.alreadySettled) {
            io.to(`delivery-${qr.deliveryBoy}`).emit("payout-success", {
                amount: result.amount,
                message: "Payout settled successfully via QR",
            });
        }
    }

    if (payments.length) {
        qr.status = "Paid";
        await RiderPayoutQr.updateOne({ _id: qr._id }, { $set: { status: "Paid", paymentId: payments[0].id } });
    } else if (qr.status === "Open" && checkedAt.getTime() > qr.expiresAt.getTime() + LATE_PAYMENT_WINDOW) {
        qr.status = "Closed";
        await RiderPayoutQr.updateOne({ _id: qr._id, status: "Open" }, { $set: { status: "Closed" } });
    }
    return qr.status;
};

/**
 * Before showing a new QR: settle any earlier one that was paid, reuse one that
 * is still valid for this amount, and close the rest so that none is paid twice.
 */
export const reuseOrCloseOpenQrs = async (deliveryBoyId: string, amount: number, io?: any) => {
    const open = await RiderPayoutQr.find({ deliveryBoy: deliveryBoyId, status: "Open" }).sort({ createdAt: -1 });
    let reusable: IRiderPayoutQr | null = null;
    let settled = false;

    for (const qr of open) {
        try {
            if ((await checkPayoutQr(qr, io)) === "Paid") settled = true;
        } catch (error: any) {
            console.error(`[PayoutQR] Could not check ${qr.razorpayId}:`, error?.error?.description || error?.message);
            continue;
        }
        if (qr.status !== "Open") continue;

        const usable = qr.expiresAt.getTime() - Date.now() > MIN_TIME_LEFT;
        if (!reusable && usable && Math.abs(qr.amount - amount) < 0.01) {
            reusable = qr;
        } else if (qr.expiresAt.getTime() > Date.now()) {
            await (qr.kind === "qr_code" ? closeRazorpayQRCode(qr.razorpayId) : cancelRazorpayPaymentLink(qr.razorpayId));
            // Stays "Open" for now, so a payment made at this very moment is still found
            await RiderPayoutQr.updateOne({ _id: qr._id }, { $set: { expiresAt: new Date() } });
        }
    }
    return { settled, reusable: settled ? null : reusable };
};

let running = false;

/** Background job: settles paid QRs even if the rider closed the app and no webhook arrived */
export const checkOpenPayoutQrs = async (io?: any) => {
    if (running) return;
    running = true;
    try {
        const open = await RiderPayoutQr.find({
            status: "Open",
            expiresAt: { $gt: new Date(Date.now() - GIVE_UP_AFTER) },
        })
            .sort({ lastCheckedAt: 1 })
            .limit(20);
        for (const qr of open) {
            try {
                await checkPayoutQr(qr, io);
            } catch (error: any) {
                console.error(`[PayoutQR] Could not check ${qr.razorpayId}:`, error?.error?.description || error?.message);
            }
        }
    } finally {
        running = false;
    }
};
