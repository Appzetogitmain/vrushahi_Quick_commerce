// @ts-nocheck
import { Router } from 'express';
import { authenticate, requireUserType } from '../middleware/auth';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { createRazorpayOrder, capturePayment, handleWebhook, verifyPaymentSignature } from '../services/paymentService';
import Order from '../models/Order';
import Payment from '../models/Payment';
import Cart from '../models/Cart';
import CartItem from '../models/CartItem';
import { isOriginAllowed } from '../utils/corsHelper';

const router = Router();

/**
 * Create Razorpay order for payment
 */
router.post('/create-order', authenticate, requireUserType('Customer'), async (req: Request, res: Response) => {
    try {
        const { orderId } = req.body;

        if (!orderId) {
            return res.status(400).json({
                success: false,
                message: 'Order ID is required',
            });
        }

        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found',
            });
        }

        // Verify order belongs to customer
        if (order.customer.toString() !== req.user!.userId) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized access to order',
            });
        }

        if (order.paymentStatus === 'Paid') {
            return res.status(400).json({ success: false, message: 'Order is already paid' });
        }

        // Its coupon has been given back, so the discounted total can no longer be paid
        if (order.couponUseReleased) {
            return res.status(400).json({ success: false, message: 'This order has expired. Please place your order again.' });
        }

        const result = await createRazorpayOrder(orderId, order.total);

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error creating Razorpay order:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to create payment order',
        });
    }
});

/**
 * Verify payment after Razorpay checkout
 */
router.post('/verify', authenticate, requireUserType('Customer'), async (req: Request, res: Response) => {
    try {
        const { orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;

        if (!orderId || !razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
            return res.status(400).json({
                success: false,
                message: 'Missing required payment verification parameters',
            });
        }

        const order = await Order.findById(orderId);
        if (!order) {
            return res.status(404).json({
                success: false,
                message: 'Order not found',
            });
        }

        // Verify order belongs to customer
        if (order.customer.toString() !== req.user!.userId) {
            return res.status(403).json({
                success: false,
                message: 'Unauthorized access to order',
            });
        }

        const io = req.app.get("io");
        const result = await capturePayment(
            orderId,
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
            io
        );

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error verifying payment:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to verify payment',
        });
    }
});

const DEFAULT_SITE = 'https://vrumarket.com';

/** The site to send the customer back to; only our own sites are accepted */
const getReturnSite = (origin: unknown): string => {
    if (typeof origin !== 'string' || !origin) return DEFAULT_SITE;
    const ours = [DEFAULT_SITE, 'https://www.vrumarket.com'].includes(origin) || isOriginAllowed(origin);
    return ours ? origin.replace(/\/$/, '') : DEFAULT_SITE;
};

/**
 * Razorpay sends the customer here after paying in redirect mode (used in the
 * mobile app, where bank popups don't open). There is no login token on this
 * request: the Razorpay signature proves the payment.
 */
router.post('/callback', async (req: Request, res: Response) => {
    const site = getReturnSite(req.query.origin);
    const goBack = (payment: string, extra: Record<string, string> = {}) =>
        res.redirect(303, `${site}/checkout?${new URLSearchParams({ payment, ...extra })}`);

    try {
        const orderId = String(req.query.orderId || '');
        const {
            razorpay_order_id: razorpayOrderId,
            razorpay_payment_id: razorpayPaymentId,
            razorpay_signature: razorpaySignature,
        } = req.body || {};

        // A failed or cancelled payment comes with error details instead
        if (!razorpayPaymentId || !razorpaySignature) return goBack('failed');

        const isGenuine = [razorpayOrderId, razorpayPaymentId, razorpaySignature].every((v) => typeof v === 'string')
            && mongoose.isValidObjectId(orderId)
            && verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
        if (!isGenuine) return goBack('unconfirmed');

        // The same callback can arrive twice; record the payment once
        const alreadyRecorded = await Payment.exists({ order: orderId, razorpayPaymentId });
        const result = alreadyRecorded
            ? { success: true }
            : await capturePayment(orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature, req.app.get('io'));

        const order = await Order.findById(orderId).select('customer status paymentStatus paymentId isParent');
        // The webhook may have marked the order paid at the same moment
        const isPaid = order?.paymentStatus === 'Paid' && order.paymentId === razorpayPaymentId;
        if (!order || !(result.success || isPaid)) {
            const isCancelled = order && ['Cancelled', 'Rejected', 'Failed'].includes(order.status);
            return goBack(isCancelled ? 'late' : 'unconfirmed');
        }

        // The page reloads after the bank, so empty the cart here
        if (!alreadyRecorded) {
            try {
                const cart = await Cart.findOneAndUpdate({ customer: order.customer }, { $set: { items: [], total: 0 } });
                if (cart) await CartItem.deleteMany({ cart: cart._id });
            } catch (cartError) {
                console.error('Error clearing cart after payment:', cartError);
            }
        }

        return goBack('success', { orderId, ...(order.isParent ? { multi: '1' } : {}) });
    } catch (error: any) {
        console.error('Error handling payment callback:', error);
        return goBack('unconfirmed');
    }
});

/**
 * Razorpay webhook endpoint
 */
router.post('/webhook', async (req: Request, res: Response) => {
    try {
        const signature = req.headers['x-razorpay-signature'] as string;

        if (!signature) {
            return res.status(400).json({
                success: false,
                message: 'Missing webhook signature',
            });
        }

        const io = req.app.get("io");
        const result = await handleWebhook(req.body, signature, io, (req as any).rawBody);

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error handling webhook:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to handle webhook',
        });
    }
});

export default router;
