// @ts-nocheck
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Payment from '../models/Payment';
import Order from '../models/Order';
import {
    covers,
    findRefundOrder,
    getGatewayRefundedAmount,
    recordGatewayRefund,
    REFUND_LOCK,
    REFUND_LOCK_MS,
} from './refundTrackingService';
import mongoose from 'mongoose';
import { settleRiderPayout } from './riderPayoutService';
import { findOrderNumber } from '../utils/orderNumber';

// Initialize Razorpay instance
const getRazorpayInstance = () => {
    const keyId = process.env.RAZORPAY_KEY_ID?.trim();
    const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

    console.log('Razorpay Init:', {
        hasKeyId: !!keyId,
        hasKeySecret: !!keySecret,
        keyIdPrefix: keyId ? keyId.substring(0, 8) : 'none'
    });

    if (!keyId || !keySecret) {
        throw new Error('Razorpay credentials not configured - please check backend .env');
    }

    return new Razorpay({
        key_id: keyId,
        key_secret: keySecret,
    });
};

/**
 * Fetch a payment from Razorpay (source of truth for amount/status/order)
 */
export const fetchRazorpayPayment = async (razorpayPaymentId: string) => {
    const razorpay = getRazorpayInstance();
    return (await razorpay.payments.fetch(razorpayPaymentId)) as any;
};

/** Payments made for a Razorpay order */
export const fetchRazorpayOrderPayments = async (razorpayOrderId: string): Promise<any[]> => {
    const result: any = await getRazorpayInstance().orders.fetchPayments(razorpayOrderId);
    return result?.items || [];
};

/** The payment once its money is really taken; an authorized payment is captured first */
export const ensurePaymentCaptured = async (razorpayPaymentId: string) => {
    const payment = await fetchRazorpayPayment(razorpayPaymentId);
    if (payment.status === 'captured') return payment;
    if (payment.status !== 'authorized') {
        throw new Error(`Payment not successful (status: ${payment.status})`);
    }
    return (await getRazorpayInstance().payments.capture(razorpayPaymentId, payment.amount, payment.currency)) as any;
};

/**
 * The rider a settlement payment was made for, or null when Razorpay doesn't say.
 * For QR codes the rider is noted on the QR, not always on the payment.
 */
export const findPayoutRiderId = async (payment: any): Promise<string | null> => {
    if (payment.notes?.deliveryBoyId) return String(payment.notes.deliveryBoyId);
    try {
        const codes: any = await getRazorpayInstance().qrCode.all({ payment_id: payment.id } as any);
        const code = codes?.items?.find((c: any) => c.notes?.type === 'RIDER_PAYOUT');
        return code ? String(code.notes.deliveryBoyId) : null;
    } catch (error: any) {
        console.warn('Could not look up the QR code of payment', payment.id, error?.error?.description || error?.message);
        return null;
    }
};

const safeEqual = (a: string, b: string) => {
    const ab = Buffer.from(a || '');
    const bb = Buffer.from(b || '');
    return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
};

/**
 * Atomically claim an order for QR/online payment so concurrent webhooks
 * (payment.captured + payment_link.paid, or retries) only process it once.
 * Returns the pre-update order document, or null if it was already claimed.
 */
const claimOrderForQrPayment = async (orderId: string, razorpayPaymentId: string) => {
    return Order.findOneAndUpdate(
        { _id: orderId, qrPaymentStatus: { $ne: 'Paid' }, paidVia: { $ne: 'CASH' } },
        {
            $set: {
                paymentStatus: 'Paid',
                qrPaymentStatus: 'Paid',
                paidVia: 'ONLINE_QR',
                paymentId: razorpayPaymentId,
            },
        },
        { new: false }
    );
};

/**
 * Post-claim processing for an order paid through a rider QR / payment link
 */
const finalizeQrOrderPayment = async (prev: any, razorpayPaymentId: string, io?: any) => {
    const order = await Order.findById(prev._id);
    if (!order) return;
    const previousStatus = prev.status;

    if (order.status === 'Pending') {
        order.status = 'Received';
        await order.save();
    }

    await propagatePaymentSuccess(order, razorpayPaymentId, 'ONLINE_QR', io);

    if (previousStatus === 'Pending' && order.status === 'Received') {
        notifyCustomerOrderPlaced(order);
        if (io) {
            try {
                const { notifySellersOfOrderUpdate } = await import('./sellerNotificationService');
                await notifySellersOfOrderUpdate(io, order.toObject(), 'NEW_ORDER');
            } catch (notifyError) {
                console.error('Error notifying sellers after QR payment:', notifyError);
            }
        }
    }

    // The rider still completes the delivery with the customer's OTP
    if (io && order.deliveryBoy) {
        io.to(`delivery-${order.deliveryBoy}`).emit('qr-payment-success', {
            orderId: order._id,
            message: 'Payment received successfully via QR'
        });
    }
};

/**
 * Propagate payment status to child orders if parent order is paid
 */
const propagatePaymentSuccess = async (
    order: any,
    paymentId: string,
    paidVia: "CASH" | "ONLINE_QR" | undefined,
    io: any,
    session?: mongoose.ClientSession
) => {
    if (order.isParent && order.childOrders?.length) {
        const childOrders = session
            ? await Order.find({ _id: { $in: order.childOrders } }).session(session)
            : await Order.find({ _id: { $in: order.childOrders } });

        for (const child of childOrders) {
            child.paymentStatus = 'Paid';
            child.paymentId = paymentId;
            if (paidVia) {
                child.paidVia = paidVia;
                child.qrPaymentStatus = 'Paid';
            }
            const previousStatus = child.status;
            if (child.status === 'Pending') {
                child.status = 'Received';
            }
            
            if (session) {
                await child.save({ session });
            } else {
                await child.save();
            }

            // Notify sellers of child order after payment
            if (previousStatus === 'Pending' && child.status === 'Received' && io) {
                try {
                    const populatedChild = await Order.findById(child._id).populate({
                        path: 'items',
                        populate: { path: 'seller' }
                    }).lean();
                    if (populatedChild) {
                        const { notifySellersOfOrderUpdate } = await import('./sellerNotificationService');
                        await notifySellersOfOrderUpdate(io, populatedChild, 'NEW_ORDER');
                    }
                } catch (notifyError) {
                    console.error("Error notifying seller of child order after payment:", notifyError);
                }
            }
        }
    }
};

/**
 * Notify customer that their order is placed (sent once payment moves it Pending -> Received)
 */
const notifyCustomerOrderPlaced = (order: any) => {
    import('./notificationService')
        .then(({ sendOrderStatusNotification }) =>
            sendOrderStatusNotification(order._id.toString(), order.customer.toString(), 'Received'))
        .catch((err) => console.error("Error sending customer order placed notification:", err));
};

/**
 * Create a Razorpay order
 */
export const createRazorpayOrder = async (
    orderId: string,
    amount: number,
    currency: string = 'INR'
) => {
    try {
        const razorpay = getRazorpayInstance();

        const options = {
            amount: Math.round(amount * 100), // Amount in paise
            currency,
            receipt: orderId,
            notes: {
                orderId,
            },
        };

        const razorpayOrder = await razorpay.orders.create(options);

        return {
            success: true,
            data: {
                razorpayOrderId: razorpayOrder.id,
                razorpayKey: process.env.RAZORPAY_KEY_ID?.trim(), // Send trimmed key to frontend
                amount: razorpayOrder.amount,
                currency: razorpayOrder.currency,
                receipt: razorpayOrder.receipt,
                orderNumber: await findOrderNumber(orderId),
            },
        };
    } catch (error: any) {
        // Log the full error object for server-side debugging
        console.error('CRITICAL: Razorpay Order Creation Error:', {
            statusCode: error.statusCode,
            error: error.error || error
        });
        
        let errorMessage = 'Failed to create Razorpay order';
        
        // Drill down into Razorpay's error structure
        if (error.statusCode === 401) {
            errorMessage = 'Razorpay Authentication Failed - Please check your API Keys in .env';
        } else if (error.error && error.error.description) {
            errorMessage = error.error.description;
        } else if (error.description) {
            errorMessage = error.description;
        } else if (error.message) {
            errorMessage = error.message;
        }

        return {
            success: false,
            message: errorMessage,
        };
    }
};

/**
 * Create a Razorpay Payment Link linked to an Order
 */
export const createRazorpayPaymentLink = async (
    orderId: string,
    razorpayOrderId: string,
    amount: number,
    description: string,
    customerInfo: { name: string; contact: string; email?: string },
    notes: any = {}
) => {
    try {
        const razorpay = getRazorpayInstance();

        // 20 minutes expiry (Razorpay requires minimum 15 minutes for Payment Links)
        const expireBy = Math.floor(Date.now() / 1000) + (20 * 60);

        const options = {
            amount: Math.round(amount * 100),
            currency: 'INR',
            accept_partial: false,
            description,
            // Removed 'order_id' and 'upi_link' as they are not supported in the root of Payment Link V1 API
            expire_by: expireBy,
            customer: {
                name: customerInfo.name || "Customer",
                contact: customerInfo.contact || "+919999999999",
                email: customerInfo.email || "customer@example.com"
            },
            notify: {
                sms: false,
                email: false
            },
            notes: {
                ...notes,
                orderId,
                razorpayOrderId // Moving the order ID to notes for reference
            }
        };

        const paymentLink = await razorpay.paymentLink.create(options as any);

        return {
            success: true,
            data: paymentLink as any
        };
    } catch (error: any) {
        console.error('CRITICAL: Razorpay Payment Link Error:', {
            statusCode: error.statusCode,
            error: error.error || error
        });

        let errorMessage = 'Failed to create Razorpay payment link';

        if (error.statusCode === 401) {
            errorMessage = 'Razorpay Authentication Failed - Please check your API Keys in .env';
        } else if (error.error && error.error.description) {
            errorMessage = error.error.description;
        } else if (error.description) {
            errorMessage = error.description;
        } else if (error.message) {
            errorMessage = error.message;
        }

        return {
            success: false,
            message: errorMessage,
        };
    }
};

/**
 * Fetch a payment link (to reuse an active one)
 */
export const fetchRazorpayPaymentLink = async (linkId: string) => {
    const razorpay = getRazorpayInstance();
    return (await razorpay.paymentLink.fetch(linkId)) as any;
};

/**
 * Cancel a payment link so it can no longer be paid. Never throws.
 */
export const cancelRazorpayPaymentLink = async (linkId?: string) => {
    if (!linkId) return;
    try {
        const razorpay = getRazorpayInstance();
        await razorpay.paymentLink.cancel(linkId);
    } catch (error: any) {
        // Already paid/expired/cancelled links can't be cancelled - that's fine
        console.warn(`[PaymentLink] Could not cancel ${linkId}:`, error?.error?.description || error?.message);
    }
};

/**
 * Create a Razorpay QR Code
 */
export const createRazorpayQRCode = async (
    amount: number,
    description: string,
    notes: any = {},
    { name = 'Vrushahi Settlement', closeBy }: { name?: string; closeBy?: Date } = {}
) => {
    try {
        const razorpay = getRazorpayInstance();

        const options: any = {
            type: 'upi_qr',
            name,
            usage: 'single_use',
            fixed_amount: true,
            payment_amount: Math.round(amount * 100),
            description,
            notes,
            ...(closeBy && { close_by: Math.floor(closeBy.getTime() / 1000) })
        };

        const qrCode = await razorpay.qrCode.create(options);

        return {
            success: true,
            data: qrCode
        };
    } catch (error: any) {
        console.error('Razorpay QR Code Error:', error);
        return {
            success: false,
            message: error.error?.description || error.message || 'Failed to create QR code',
        };
    }
};

/**
 * Fetch a QR code (to reuse an active one)
 */
export const fetchRazorpayQRCode = async (qrCodeId: string) => {
    return (await getRazorpayInstance().qrCode.fetch(qrCodeId)) as any;
};

/**
 * Close a QR code so it can no longer be paid. Never throws.
 */
export const closeRazorpayQRCode = async (qrCodeId: string) => {
    try {
        await getRazorpayInstance().qrCode.close(qrCodeId);
    } catch (error: any) {
        // Already paid/expired QR codes can't be closed - that's fine
        console.warn(`[QR] Could not close ${qrCodeId}:`, error?.error?.description || error?.message);
    }
};

/**
 * Successful, not refunded payments received on a QR code or payment link
 */
export const fetchPayoutPayments = async (razorpayId: string, kind: 'qr_code' | 'payment_link'): Promise<any[]> => {
    const razorpay = getRazorpayInstance();
    let payments: any[];
    if (kind === 'qr_code') {
        payments = ((await razorpay.qrCode.fetchAllPayments(razorpayId)) as any)?.items || [];
    } else {
        const link: any = await razorpay.paymentLink.fetch(razorpayId);
        const ids = (link?.payments || []).map((p: any) => p.payment_id).filter(Boolean);
        payments = await Promise.all(ids.map((id: string) => razorpay.payments.fetch(id)));
    }
    return payments.filter((p: any) => p.status === 'captured' && !(p.amount_refunded > 0));
};

/**
 * Verify Razorpay payment signature
 */
export const verifyPaymentSignature = (
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string
): boolean => {
    try {
        const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

        if (!keySecret) {
            throw new Error('Razorpay key secret not configured');
        }

        const body = razorpayOrderId + '|' + razorpayPaymentId;
        const expectedSignature = crypto
            .createHmac('sha256', keySecret)
            .update(body)
            .digest('hex');

        return expectedSignature === razorpaySignature;
    } catch (error) {
        console.error('Error verifying payment signature:', error);
        return false;
    }
};

/**
 * Capture payment and update order
 */
export const capturePayment = async (
    orderId: string,
    razorpayOrderId: string,
    razorpayPaymentId: string,
    razorpaySignature: string,
    io?: any
) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        // Verify signature
        const isValid = verifyPaymentSignature(
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature
        );

        if (!isValid) {
            throw new Error('Invalid payment signature');
        }

        // Find order
        const order = await Order.findById(orderId).session(session);
        if (!order) {
            throw new Error('Order not found');
        }

        if (order.paymentStatus === 'Paid' && order.paymentId && order.paymentId !== razorpayPaymentId) {
            throw new Error('Order is already paid');
        }
        if (['Cancelled', 'Rejected', 'Failed'].includes(order.status)) {
            // The payment.captured webhook refunds this payment automatically
            throw new Error('This order was cancelled because payment took too long. Your money will be refunded automatically.');
        }

        // Make sure the paid Razorpay payment really belongs to THIS order and full amount
        const rzpPayment = await fetchRazorpayPayment(razorpayPaymentId);
        if (rzpPayment.order_id !== razorpayOrderId) {
            throw new Error('Payment does not belong to this Razorpay order');
        }
        if (!['captured', 'authorized'].includes(rzpPayment.status)) {
            throw new Error(`Payment not successful (status: ${rzpPayment.status})`);
        }
        if (rzpPayment.notes?.orderId && rzpPayment.notes.orderId !== orderId.toString()) {
            throw new Error('Payment was made for a different order');
        }
        if (rzpPayment.amount < Math.round(order.total * 100)) {
            throw new Error('Paid amount is less than order total');
        }

        // Create payment record
        const payment = new Payment({
            order: orderId,
            customer: order.customer,
            paymentMethod: 'Online',
            paymentGateway: 'Razorpay',
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
            amount: order.total,
            currency: 'INR',
            status: 'Completed',
            paidAt: new Date(),
            gatewayResponse: {
                success: true,
                message: 'Payment captured successfully',
            },
        });

        await payment.save({ session });

        // Update Platform Wallet tracking
        try {
            const PlatformWallet = (await import('../models/PlatformWallet')).default;
            await PlatformWallet.getWallet(); // make sure it exists
            // $inc, so a refund deducted at the same moment is not overwritten
            await PlatformWallet.updateOne(
                {},
                { $inc: { totalPlatformEarning: order.total, currentPlatformBalance: order.total } },
                { session }
            );
        } catch (pwError) {
            console.error("Error updating platform wallet in capturePayment:", pwError);
        }

        // Update order
        order.paymentStatus = 'Paid';
        order.paymentId = razorpayPaymentId;
        // Keep status as Placed/Received or whatever was set.
        // Usually, online payment orders start as 'Pending' and move to 'Received'
        const becameReceived = order.status === 'Pending';
        if (order.status === 'Pending') {
            order.status = 'Received';
            
            // Notify sellers of new order after payment
            if (io) {
                try {
                    const { notifySellersOfOrderUpdate } = await import('./sellerNotificationService');
                    await notifySellersOfOrderUpdate(io, order.toObject(), 'NEW_ORDER');
                } catch (notifyError) {
                    console.error("Error notifying sellers after payment:", notifyError);
                }
            }
        }
        await order.save({ session });

        // Propagate payment success to child orders (multi-store support)
        await propagatePaymentSuccess(order, razorpayPaymentId, undefined, io, session);

        await session.commitTransaction();

        if (becameReceived) notifyCustomerOrderPlaced(order);

        // Trigger creation of Pending commissions in the background after transaction commits successfully
        (async () => {
            try {
                const { createPendingCommissions } = await import('./commissionService');
                if (order.isParent && order.childOrders?.length) {
                    for (const childId of order.childOrders) {
                        await createPendingCommissions(childId.toString());
                    }
                } else {
                    await createPendingCommissions(orderId);
                }
            } catch (commError) {
                console.error("Failed to create pending commissions after payment:", commError);
            }
        })();

        return {
            success: true,
            message: 'Payment captured successfully',
            data: {
                paymentId: payment._id,
                orderId: order._id,
            },
        };
    } catch (error: any) {
        await session.abortTransaction();
        console.error('Error capturing payment:', error);
        return {
            success: false,
            message: error.message || 'Failed to capture payment',
        };
    } finally {
        session.endSession();
    }
};

/** Tell the admin about a refund that needs their attention */
const notifyAdminAboutRefund = async (title: string, message: string) => {
    try {
        const { sendBroadcastNotification } = await import('./notificationService');
        await sendBroadcastNotification("Admin", title, message, {
            type: "Payment",
            link: "/admin/orders/pending-refund",
            priority: "High",
        });
    } catch (err) {
        console.error("[Refund] Failed to notify admin:", err);
    }
};

/** "ORD-1-2 (main order ORD-1)" */
const describeOrder = async (order: any) => {
    const main = order.parentOrder ? await findOrderNumber(order.parentOrder) : null;
    return main ? `${order.orderNumber} (main order ${main})` : order.orderNumber;
};

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Automatically refund a cancelled/rejected online-paid order through Razorpay.
 * A store of a multi-store order gets back only its own total, never the whole payment.
 * Safe to call multiple times: claims the order atomically, and asks Razorpay what was already
 * refunded for it before sending anything.
 */
export const autoRefundOrder = async (orderId: string) => {
    // Atomically claim: only one process may refund this order
    const order: any = await Order.findOneAndUpdate(
        {
            _id: orderId,
            adminRefundStatus: 'Pending',
            paymentStatus: 'Paid',
            $or: [{ adminRefundReference: { $exists: false } }, { adminRefundReference: null }, { adminRefundReference: '' }],
        },
        { $set: { adminRefundReference: REFUND_LOCK, refundClaimedAt: new Date() } },
        { new: true }
    );
    if (!order) return { success: false, message: 'Order not eligible or already being refunded' };

    const release = async (reason: string) => {
        const released = await Order.updateOne(
            { _id: orderId, adminRefundReference: REFUND_LOCK },
            { $set: { adminRefundReference: '', adminRefundNotes: `Auto refund failed: ${reason}` } }
        );
        console.error(`[AutoRefund] Order ${order.orderNumber}: ${reason}`);
        if (released.modifiedCount) {
            const latest: any = await Order.findById(orderId);
            const due = Number(order.total) - getGatewayRefundedAmount(latest || order);
            await notifyAdminAboutRefund(
                "Pending Manual Refund",
                `Order #${await describeOrder(order)} needs a manual refund of ₹${due.toFixed(2)}. Auto refund failed: ${reason}`
            );
        }
        return { success: false, message: reason };
    };

    try {
        // Multi-store parent: each child order refunds its own share
        if (order.isParent && order.childOrders?.length) {
            const activeChildren = await Order.countDocuments({
                _id: { $in: order.childOrders },
                status: { $nin: ['Cancelled', 'Rejected', 'Failed'] },
            });
            if (activeChildren === 0) {
                await Order.updateOne(
                    { _id: orderId },
                    { $set: { adminRefundStatus: 'Not Applicable', adminRefundReference: '', adminRefundNotes: 'Refunded per store via child orders' } }
                );
                return { success: true, message: 'Handled via child orders' };
            }
            return await release('Parent order cancelled while some store orders are still active - review manually');
        }

        const razorpayPaymentId = order.paymentId;
        if (!razorpayPaymentId || !String(razorpayPaymentId).startsWith('pay_')) {
            return await release('No Razorpay payment ID on order');
        }

        const razorpay = getRazorpayInstance();
        const mainOrderId = String(order.parentOrder || order._id);
        const mainOrderNumber = order.parentOrder ? await findOrderNumber(mainOrderId) : order.orderNumber;
        const TRIES = 3;
        let problem = '';

        // The last round only looks whether the last try got through
        for (let attempt = 1; attempt <= TRIES + 1; attempt++) {
            if (attempt > 1) await wait(2000);

            const payment = await fetchRazorpayPayment(razorpayPaymentId);
            if (payment.status !== 'captured' && payment.status !== 'refunded') {
                return await release(`Razorpay payment status is '${payment.status}', cannot refund`);
            }

            // What this payment already gave back: an earlier try may have gone through unnoticed
            let refundedPaise = 0;
            let lastRefundId = '';
            const sent: any = await razorpay.payments.fetchMultipleRefund(razorpayPaymentId, { count: 100 });
            for (const refund of sent?.items || []) {
                if (refund.status === 'failed') continue;
                const { order: owner } = await findRefundOrder({ ...refund, payment_id: razorpayPaymentId });
                if (!owner) {
                    return await release(
                        `Refund ${refund.id} of ₹${(refund.amount / 100).toFixed(2)} on this payment names no store order. Check in Razorpay whether it was for this one`
                    );
                }
                if (String(owner._id) !== String(order._id)) continue;
                await recordGatewayRefund(orderId, { ...refund, payment_id: razorpayPaymentId });
                refundedPaise += refund.amount;
                lastRefundId = refund.id;
            }

            const duePaise = Math.round(Number(order.total) * 100) - refundedPaise;
            if (covers(refundedPaise / 100, Number(order.total))) {
                console.log(`[AutoRefund] Order ${order.orderNumber} is refunded (${lastRefundId})`);
                return { success: true, message: 'Refund initiated', data: { refundId: lastRefundId, amount: refundedPaise / 100 } };
            }
            if (attempt > TRIES) break;

            const amountPaise = Math.min(duePaise, payment.amount - (payment.amount_refunded || 0));
            if (!covers(amountPaise / 100, duePaise / 100)) {
                return await release(`Only ₹${(Math.max(0, amountPaise) / 100).toFixed(2)} of this payment is left to refund`);
            }

            let refund: any;
            try {
                refund = await razorpay.payments.refund(razorpayPaymentId, {
                    amount: amountPaise,
                    speed: 'normal',
                    notes: {
                        orderId: order._id.toString(),
                        storeOrderNumber: order.orderNumber,
                        mainOrderId,
                        mainOrderNumber,
                        reason: `Order ${order.status}`,
                    },
                });
            } catch (error: any) {
                problem = error?.error?.description || error?.message || 'Razorpay refund error';
                // Try again when another store's refund is being processed, or when it is unknown whether this one went through
                const isRefused = error?.statusCode >= 400 && error.statusCode < 500 && error.statusCode !== 429;
                if (isRefused && !/in progress|try again/i.test(problem)) return await release(problem);
                console.warn(`[AutoRefund] Order ${order.orderNumber}: ${problem}, checking again`);
                continue;
            }

            try {
                const { isFailed } = await recordGatewayRefund(orderId, { ...refund, payment_id: razorpayPaymentId, amount: amountPaise });
                if (isFailed) return await release(`Razorpay could not complete refund ${refund.id}`);
            } catch (error) {
                // The money is on its way: keep the order locked, recoverStuckRefunds saves it later
                console.error(`[AutoRefund] Order ${order.orderNumber}: refund ${refund.id} was sent but not saved:`, error);
                return { success: true, message: 'Refund sent, not saved yet', data: { refundId: refund.id, amount: amountPaise / 100 } };
            }
            console.log(`[AutoRefund] Order ${order.orderNumber} refunded ₹${amountPaise / 100} (${refund.id})`);
            return { success: true, message: 'Refund initiated', data: { refundId: refund.id, amount: amountPaise / 100 } };
        }
        return await release(problem);
    } catch (error: any) {
        const reason = error?.error?.description || error?.message || 'Razorpay refund error';
        return await release(`${reason}. Check in Razorpay that nothing was refunded before sending it by hand`);
    }
};

/** Finish refunds that were cut off, for example by a server restart */
export const recoverStuckRefunds = async () => {
    const now = Date.now();
    const stuck = await Order.find({
        adminRefundStatus: 'Pending',
        paymentStatus: 'Paid',
        $or: [
            { adminRefundReference: REFUND_LOCK, refundClaimedAt: { $lt: new Date(now - REFUND_LOCK_MS) } },
            { adminRefundReference: '', refundClaimedAt: { $exists: false }, refundRequestedAt: { $lt: new Date(now - 60 * 1000) } },
        ],
    }).select('adminRefundReference refundClaimedAt').limit(50).lean();

    for (const order of stuck as any[]) {
        if (order.adminRefundReference === REFUND_LOCK) {
            const freed = await Order.updateOne(
                { _id: order._id, adminRefundReference: REFUND_LOCK, refundClaimedAt: order.refundClaimedAt },
                { $set: { adminRefundReference: '' } }
            );
            if (!freed.modifiedCount) continue;
        }
        await autoRefundOrder(String(order._id));
    }
};

/**
 * Handle Razorpay webhook
 */
export const handleWebhook = async (
    body: any,
    signature: string,
    io?: any,
    rawBody?: string
): Promise<{ success: boolean; message: string }> => {
    try {
        const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();

        if (!webhookSecret) {
            throw new Error('Razorpay webhook secret not configured');
        }

        // Verify webhook signature against the exact raw body Razorpay sent
        const shasum = crypto.createHmac('sha256', webhookSecret);
        shasum.update(rawBody ?? JSON.stringify(body));
        const digest = shasum.digest('hex');

        if (!safeEqual(digest, signature)) {
            console.error('Webhook signature mismatch');
            throw new Error('Invalid webhook signature');
        }

        const event = body.event;
        console.log('Razorpay Webhook Event:', event);

        // A failure here is reported to Razorpay, so that it sends the event again
        const riderPayout = getRiderPayout(body);
        if (riderPayout) {
            await handleRiderPayout(riderPayout, io);
            return { success: true, message: 'Webhook processed successfully' };
        }

        // Same here: GST a seller paid to the admin
        if (event === 'payment.captured') {
            const payment = body.payload.payment.entity;
            const { completeGstPayment } = await import('./gstService');
            if (await completeGstPayment(payment.order_id, payment.id)) {
                return { success: true, message: 'Webhook processed successfully' };
            }
        }

        // Handle different events
        switch (event) {
            case 'payment.captured':
                await handlePaymentCaptured(body.payload.payment.entity, io);
                break;

            case 'payment_link.paid':
                await handlePaymentLinkPaid(body, io);
                break;

            case 'qr_code.credited': {
                const orderId = body.payload.qr_code?.entity?.notes?.orderId;
                if (orderId) await settleQrOrderPayment(String(orderId), body.payload.payment.entity.id, io);
                break;
            }

            case 'payment.failed':
                await handlePaymentFailed(body.payload.payment.entity);
                break;

            case 'refund.created':
            case 'refund.processed':
            case 'refund.failed': {
                const refund = body.payload.refund.entity;
                const status = event === 'refund.created' ? refund.status : event.replace('refund.', '');
                await handleRefundEvent({ ...refund, status });
                break;
            }
                break;

            default:
                console.log('Unhandled webhook event:', event);
        }

        return {
            success: true,
            message: 'Webhook processed successfully',
        };
    } catch (error: any) {
        console.error('Error handling webhook:', error);
        return {
            success: false,
            message: error.message || 'Failed to process webhook',
        };
    }
};

// Helper functions for webhook events
const handlePaymentCaptured = async (payload: any, io?: any) => {
    try {
        const razorpayPaymentId = payload.id;
        const razorpayOrderId = payload.order_id;
        const orderIdFromNotes = payload.notes?.orderId;

        // Find order either by Order ID in notes (for QR) or Razorpay Order ID
        let order;
        if (orderIdFromNotes) {
            order = await Order.findById(orderIdFromNotes);
        } else if (razorpayOrderId) {
            order = await Order.findOne({ $or: [{ qrRazorpayOrderId: razorpayOrderId }, { paymentId: razorpayOrderId }] });
        }

        // UPI QR payments have no Razorpay order; searching without one would match an unrelated payment
        if (!order && razorpayOrderId) {
            // Check if payment mapping exists
            const payment = await Payment.findOne({ razorpayOrderId });
            if (payment) order = await Order.findById(payment.order);
        }

        // Rider QR / payment link payment: claim atomically, process once
        // (checkout orders also carry notes.orderId, so require a QR marker)
        const isRiderQr = !!orderIdFromNotes && (!!payload.notes?.razorpayOrderId || order?.qrPaymentStatus === 'Pending');
        if (order && isRiderQr) {
            const prev = await claimOrderForQrPayment(order._id, razorpayPaymentId);
            if (prev) await finalizeQrOrderPayment(prev, razorpayPaymentId, io);
            return;
        }

        if (order) {
            // Customer checkout payment; /verify handles the full capture flow
            if (order.paymentStatus === "Paid" || order.paymentStatus === "Refunded") {
                return;
            }

            // Paid after the order was already cancelled (e.g. unpaid-order timeout) -> refund it
            if (['Cancelled', 'Rejected', 'Failed'].includes(order.status)) {
                try {
                    const razorpay = getRazorpayInstance();
                    await razorpay.payments.refund(razorpayPaymentId, {
                        notes: { orderId: order._id.toString(), reason: 'Payment received after order was cancelled' },
                    });
                    console.warn(`[Webhook] Refunded late payment ${razorpayPaymentId} for cancelled order ${order.orderNumber}`);
                } catch (refundErr: any) {
                    console.error(`[Webhook] Failed to refund late payment ${razorpayPaymentId}:`, refundErr?.error?.description || refundErr?.message);
                }
                return;
            }

            order.paymentStatus = 'Paid';
            order.paymentId = razorpayPaymentId;

            const previousStatus = order.status;
            if (order.status === 'Pending') {
                order.status = 'Received';
            }

            await order.save();

            // Propagate payment success to child orders (multi-store support)
            await propagatePaymentSuccess(order, razorpayPaymentId, undefined, io);

            // Notify sellers if status changed to Received
            if (previousStatus === 'Pending' && order.status === 'Received') notifyCustomerOrderPlaced(order);

            if (previousStatus === 'Pending' && order.status === 'Received' && io) {
                try {
                    const { notifySellersOfOrderUpdate } = await import('./sellerNotificationService');
                    await notifySellersOfOrderUpdate(io, order.toObject(), 'NEW_ORDER');
                } catch (notifyError) {
                    console.error("Error notifying sellers in handlePaymentCaptured:", notifyError);
                }
            }

            // A rider still completes the delivery with the customer's OTP

            // Emit socket if available
            if (io && order.deliveryBoy) {
                io.to(`delivery-${order.deliveryBoy}`).emit('qr-payment-success', {
                    orderId: order._id,
                    message: 'Payment confirmed successfully'
                });
            }
        }
    } catch (error) {
        console.error('Error handling payment captured:', error);
    }
};

/**
 * The payment of a rider settling cash with the admin, if this event is one.
 * The same payment can arrive as payment.captured and as qr_code.credited or
 * payment_link.paid; settleRiderPayout counts it once.
 */
const getRiderPayout = (body: any) => {
    if (!['payment.captured', 'payment_link.paid', 'qr_code.credited'].includes(body.event)) return null;
    const payment = body.payload?.payment?.entity;
    if (!payment?.id) return null;
    const notes = {
        ...body.payload.qr_code?.entity?.notes,
        ...body.payload.payment_link?.entity?.notes,
        ...payment.notes,
    };
    return notes.type === 'RIDER_PAYOUT' ? { ...payment, notes } : null;
};

const handleRiderPayout = async (payment: any, io?: any) => {
    const deliveryBoyId = payment.notes.deliveryBoyId;
    const Delivery = (await import('../models/Delivery')).default;
    if (!mongoose.isValidObjectId(deliveryBoyId) || !(await Delivery.exists({ _id: deliveryBoyId }))) {
        // Sending the event again can't fix this
        console.error(`[Payout] Payment ${payment.id} names an unknown rider: ${deliveryBoyId}`);
        return;
    }

    const result = await settleRiderPayout({
        deliveryBoyId: String(deliveryBoyId),
        amount: payment.amount / 100,
        paymentId: payment.id,
        remark: 'Razorpay QR payout',
    });
    if (io && !result.alreadySettled) {
        io.to(`delivery-${deliveryBoyId}`).emit('payout-success', {
            amount: result.amount,
            message: 'Payout settled successfully via QR'
        });
    }
};

/**
 * Mark an order as paid through the QR / payment link the rider showed.
 * Safe to call more than once for the same payment.
 */
const settleQrOrderPayment = async (orderId: string, razorpayPaymentId: string, io?: any) => {
    const prev = await claimOrderForQrPayment(orderId, razorpayPaymentId);
    if (prev) {
        await finalizeQrOrderPayment(prev, razorpayPaymentId, io);
        return;
    }

    // Already processed - or the rider collected cash while the customer also paid the QR.
    const latest: any = await Order.findById(orderId).select('paidVia paymentId orderNumber');
    if (latest?.paidVia === 'CASH' && latest.paymentId !== razorpayPaymentId) {
        try {
            const razorpay = getRazorpayInstance();
            await razorpay.payments.refund(razorpayPaymentId, {
                notes: { orderId: String(orderId), reason: 'Order already paid in cash' },
            });
            console.warn(`[QR] Order ${latest.orderNumber} was paid in cash; refunded duplicate QR payment ${razorpayPaymentId}`);
        } catch (refundErr: any) {
            console.error(`[QR] Failed to refund duplicate QR payment ${razorpayPaymentId}:`, refundErr?.error?.description || refundErr?.message);
        }
    }
};

/**
 * Ask Razorpay whether an order's UPI QR was paid, and mark the order paid if so.
 * Works without the webhook.
 */
export const checkOrderQrPayment = async (order: { _id: any; qrCodeId?: string }, io?: any): Promise<boolean> => {
    if (!order.qrCodeId) return false;
    const [payment] = await fetchPayoutPayments(order.qrCodeId, 'qr_code');
    if (!payment) return false;
    await settleQrOrderPayment(String(order._id), payment.id, io);
    return true;
};

/**
 * Drop an order's unpaid QR because the customer paid cash instead. Returns true
 * when the customer had already paid the QR, so cash must not be recorded.
 * Otherwise marks the QR cancelled on the order (the caller saves it).
 */
export const dropOrderQrForCash = async (order: any, io?: any): Promise<boolean> => {
    if (order.qrPaymentStatus !== 'Pending') return false;
    if (order.qrCodeId) {
        await closeRazorpayQRCode(order.qrCodeId);
        try {
            if (await checkOrderQrPayment(order, io)) return true;
        } catch (error: any) {
            // Don't hold up the delivery: the background job refunds a QR payment made as well as cash
            console.error(`[QR] Could not check ${order.qrCodeId}:`, error?.error?.description || error?.message);
        }
    }
    await cancelRazorpayPaymentLink(order.qrPaymentLinkId);
    order.qrPaymentStatus = 'Cancelled';
    return false;
};

/** A payment started just before the QR expired can still arrive a little later */
const ORDER_QR_LATE_PAYMENT_MS = 15 * 60 * 1000;
let checkingOrderQrs = false;

/**
 * Background job: finds paid order QRs even if the rider closed the app and no
 * webhook arrived. Includes QRs dropped for cash, so a double payment is refunded.
 */
export const checkOpenOrderQrs = async (io?: any) => {
    if (checkingOrderQrs) return;
    checkingOrderQrs = true;
    try {
        const orders = await Order.find({
            qrExpiryAt: { $gt: new Date(Date.now() - ORDER_QR_LATE_PAYMENT_MS) },
            qrCodeId: { $exists: true },
            qrPaymentStatus: { $in: ['Pending', 'Cancelled'] },
        }).select('qrCodeId').lean();
        for (const order of orders) {
            try {
                await checkOrderQrPayment(order as any, io);
            } catch (error: any) {
                console.error(`[QR] Could not check ${order.qrCodeId}:`, error?.error?.description || error?.message);
            }
        }
    } finally {
        checkingOrderQrs = false;
    }
};

const handlePaymentLinkPaid = async (body: any, io?: any) => {
    try {
        const payload = body.payload;
        const paymentLink = payload.payment_link.entity;
        const razorpayPaymentId = payload.payment.entity.id;

        const orderId = paymentLink.notes?.orderId;
        if (!orderId) return;

        // Ignore stale links (rider regenerated QR or switched to cash)
        const current = await Order.findById(orderId).select('qrPaymentLinkId');
        if (!current) return;
        if (current.qrPaymentLinkId && current.qrPaymentLinkId !== paymentLink.id) {
            console.warn(`[Webhook] Payment link ${paymentLink.id} is not the active link for order ${orderId}; needs manual review/refund`);
        }

        await settleQrOrderPayment(String(orderId), razorpayPaymentId, io);
    } catch (error) {
        console.error('Error handling payment link paid:', error);
    }
};

const handlePaymentFailed = async (payload: any) => {
    try {
        const razorpayOrderId = payload.order_id;
        // UPI QR payments have no Razorpay order; searching without one would match an unrelated payment
        if (!razorpayOrderId) return;

        // Find payment record
        const payment = await Payment.findOne({ razorpayOrderId });

        if (payment) {
            payment.status = 'Failed';
            payment.gatewayResponse = {
                success: false,
                message: payload.error_description || 'Payment failed',
                rawResponse: payload,
            };
            await payment.save();

            // Update order
            await Order.findByIdAndUpdate(payment.order, {
                paymentStatus: 'Failed',
            });
        }
    } catch (error) {
        console.error('Error handling payment failed:', error);
    }
};

/** Save a refund, or what became of it, on the store order it belongs to. Errors make Razorpay send it again. */
const handleRefundEvent = async (refund: any) => {
    const { order, storeCount } = await findRefundOrder(refund);
    const amount = (refund.amount / 100).toFixed(2);

    if (!order) {
        console.warn(`[Refund] ${refund.id} on payment ${refund.payment_id} matches no store order`);
        if (storeCount < 2) return;
        // Made in the Razorpay dashboard without saying for which store; tell the admin once
        const Notification = (await import('../models/Notification')).default;
        if (await Notification.exists({ recipientType: 'Admin', message: { $regex: refund.id } })) return;
        const store: any = await Order.findOne({ paymentId: refund.payment_id, isParent: { $ne: true } }).select('parentOrder');
        await notifyAdminAboutRefund(
            "Refund Without Store Order",
            `Refund ${refund.id} of ₹${amount} for main order #${await findOrderNumber(store.parentOrder)} does not say which of its ${storeCount} stores it is for, so no order was updated.`
        );
        return;
    }

    const { failedNow } = await recordGatewayRefund(String(order._id), refund);
    if (failedNow) {
        await notifyAdminAboutRefund(
            "Refund Failed",
            `Razorpay could not complete refund ${refund.id} of ₹${amount} for order #${await describeOrder(order)}.`
        );
    }
};
