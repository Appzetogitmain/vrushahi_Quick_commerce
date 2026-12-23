import { Request, Response } from 'express';
import { getCommissionSummary } from '../../../services/commissionService';
import Delivery from '../../../models/Delivery';
import { createRazorpayOrder, verifyPaymentSignature, createRazorpayQRCode, createRazorpayPaymentLink, fetchRazorpayPayment } from '../../../services/paymentService';
import { settleRiderPayout } from '../../../services/riderPayoutService';
import { checkPayoutQr, reuseOrCloseOpenQrs } from '../../../services/riderPayoutQrService';
import RiderPayoutQr from '../../../models/RiderPayoutQr';
import CashCollection from '../../../models/CashCollection';
import AppSettings from '../../../models/AppSettings';
import {
    getWalletBalance,
    getWalletTransactions,
    createWithdrawalRequest,
    getWithdrawalRequests,
} from '../../../services/walletManagementService';

/**
 * Get delivery boy wallet balance
 */
export const getBalance = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const balance = await getWalletBalance(deliveryBoyId, 'DELIVERY_BOY');
        const deliveryBoy = await Delivery.findById(deliveryBoyId).select('pendingAdminPayout cashCollected');
        const settings = await AppSettings.getSettings();
        const deliveryConfig = {
            basePay: settings?.deliveryConfig?.deliveryBoyBasePay || 0,
            kmRate: settings?.deliveryConfig?.deliveryBoyKmRate || 0
        };

        return res.status(200).json({
            success: true,
            data: {
                balance,
                pendingAdminPayout: deliveryBoy?.pendingAdminPayout || 0,
                cashCollected: deliveryBoy?.cashCollected || 0,
                deliveryConfig
            },
        });
    } catch (error: any) {
        console.error('Error getting wallet balance:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to get wallet balance',
        });
    }
};

/**
 * Get delivery boy wallet transactions
 */
export const getTransactions = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const { page = 1, limit = 20 } = req.query;

        const result = await getWalletTransactions(
            deliveryBoyId,
            'DELIVERY_BOY',
            Number(page),
            Number(limit)
        );

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error getting wallet transactions:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to get wallet transactions',
        });
    }
};

/**
 * Request withdrawal
 */
export const requestWithdrawal = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const { amount, paymentMethod } = req.body;

        if (!amount || amount <= 0) {
            return res.status(400).json({
                success: false,
                message: 'Invalid withdrawal amount',
            });
        }

        if (!paymentMethod || !['Bank Transfer', 'UPI'].includes(paymentMethod)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid payment method',
            });
        }

        const result = await createWithdrawalRequest(
            deliveryBoyId,
            'DELIVERY_BOY',
            amount,
            paymentMethod
        );

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(201).json(result);
    } catch (error: any) {
        console.error('Error requesting withdrawal:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to request withdrawal',
        });
    }
};

/**
 * Get delivery boy withdrawal requests
 */
export const getWithdrawals = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const { status } = req.query;

        const result = await getWithdrawalRequests(
            deliveryBoyId,
            'DELIVERY_BOY',
            status as string
        );

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error getting withdrawal requests:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to get withdrawal requests',
        });
    }
};

/**
 * Get delivery boy commission earnings
 */
export const getCommissions = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;

        const result = await getCommissionSummary(deliveryBoyId, 'DELIVERY_BOY');

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error('Error getting commission earnings:', error);
        return res.status(500).json({
            success: false,
            message: error.message || 'Failed to get commission earnings',
        });
    }
};

/**
 * Get Admin Payout Settings (for rider)
 */
export const getPayoutSettings = async (req: Request, res: Response) => {
    try {
        const settings = await AppSettings.getSettings();
        const deliveryBoy = await Delivery.findById(req.user!.userId);
        
        return res.status(200).json({
            success: true,
            data: {

                riderCashLimit: settings.riderCashLimit || 500,
                individualCashLimit: deliveryBoy?.cashLimit,
                paymentStatus: deliveryBoy?.paymentStatus || 'Clear'
            }
        });
    } catch (error: any) {
        console.error("Error getting payout settings:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

const RAZORPAY_QR_LIFETIME_MS = 2 * 60 * 60 * 1000; // single-use QR codes, when Razorpay doesn't say

/**
 * For checking real payments cheaply: the rider whose mobile is in
 * PAYOUT_QR_TEST_MOBILE gets a ₹2 QR. Only the ₹2 paid is settled.
 */
const TEST_QR_AMOUNT = 2;
const isTestRider = async (deliveryBoyId: string) => {
    const testMobile = process.env.PAYOUT_QR_TEST_MOBILE?.replace(/\D/g, '').slice(-10);
    if (testMobile?.length !== 10) return false;
    const rider = await Delivery.findById(deliveryBoyId).select('mobile');
    return String(rider?.mobile || '').replace(/\D/g, '').slice(-10) === testMobile;
};

/**
 * Generate Razorpay QR Code for Payout
 */
export const generatePayoutQR = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        let amount = Number(req.body.amount);

        if (!(amount > 0)) {
            return res.status(400).json({ success: false, message: "Invalid amount" });
        }

        if (await isTestRider(deliveryBoyId)) {
            amount = Math.min(amount, TEST_QR_AMOUNT);
        }

        // An earlier QR may already be paid; never ask the rider to pay again
        const { settled, reusable } = await reuseOrCloseOpenQrs(deliveryBoyId, amount, req.app.get("io"));
        if (settled) {
            return res.status(200).json({ success: true, data: { alreadyPaid: true } });
        }

        const deliveryBoy = await Delivery.findById(deliveryBoyId);
        if (!deliveryBoy) {
            return res.status(404).json({ success: false, message: "Delivery boy not found" });
        }

        const description = `Settlement for ${deliveryBoy.name} (${deliveryBoy.mobile})`;
        const notes = {
            deliveryBoyId: deliveryBoy._id.toString(),
            type: "RIDER_PAYOUT",
            amount: amount
        };

        if (amount > (deliveryBoy.pendingAdminPayout || 0) + 0.01) {
            return res.status(400).json({ success: false, message: `Amount exceeds pending admin payout of ₹${deliveryBoy.pendingAdminPayout || 0}` });
        }

        if (reusable) {
            return res.status(200).json({
                success: true,
                data: { id: reusable.razorpayId, image_url: reusable.imageUrl, short_url: reusable.shortUrl, payment_amount: Math.round(reusable.amount * 100) }
            });
        }

        const result = await createRazorpayQRCode(amount, description, notes);
        if (result.success) {
            const qr: any = result.data;
            await RiderPayoutQr.create({
                deliveryBoy: deliveryBoy._id,
                razorpayId: qr.id,
                kind: 'qr_code',
                amount,
                imageUrl: qr.image_url,
                expiresAt: qr.close_by ? new Date(qr.close_by * 1000) : new Date(Date.now() + RAZORPAY_QR_LIFETIME_MS),
            });
            return res.status(200).json(result);
        }

        // Fallback: QR Codes API not enabled on this Razorpay account -> use a Payment Link
        // (rendered as a scannable QR on the frontend)
        console.warn('[PayoutQR] QR Codes API failed, falling back to Payment Link:', result.message);
        const linkResult = await createRazorpayPaymentLink(
            `PAYOUT-${deliveryBoy._id}`,
            '',
            amount,
            description,
            { name: deliveryBoy.name, contact: deliveryBoy.mobile ? `+91${String(deliveryBoy.mobile).replace(/^\+?91/, '')}` : '' },
            notes
        );
        if (!linkResult.success) {
            return res.status(400).json(linkResult);
        }
        const link: any = linkResult.data;
        await RiderPayoutQr.create({
            deliveryBoy: deliveryBoy._id,
            razorpayId: link.id,
            kind: 'payment_link',
            amount,
            shortUrl: link.short_url,
            expiresAt: link.expire_by ? new Date(link.expire_by * 1000) : new Date(Date.now() + RAZORPAY_QR_LIFETIME_MS),
        });
        return res.status(200).json({
            success: true,
            data: { id: link.id, short_url: link.short_url, payment_amount: link.amount, type: 'payment_link' }
        });
    } catch (error: any) {
        console.error("Error generating payout QR:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Has this settlement QR been paid? Asks Razorpay directly and settles the payment if so.
 */
export const getPayoutQRStatus = async (req: Request, res: Response) => {
    try {
        const qr = await RiderPayoutQr.findOne({ razorpayId: req.params.id, deliveryBoy: req.user!.userId });
        if (!qr) {
            return res.status(404).json({ success: false, message: "QR not found" });
        }
        const status = await checkPayoutQr(qr, req.app.get("io"));
        return res.status(200).json({
            success: true,
            data: { status, expired: status !== "Paid" && qr.expiresAt.getTime() <= Date.now() }
        });
    } catch (error: any) {
        console.error("Error checking payout QR:", error?.error?.description || error);
        return res.status(502).json({ success: false, message: "Could not check the payment right now" });
    }
};

export const createAdminPayoutOrder = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const { amount } = req.body;

        if (!amount || amount <= 0) {
            return res.status(400).json({ success: false, message: "Invalid amount" });
        }

        const deliveryBoy = await Delivery.findById(deliveryBoyId);
        if (!deliveryBoy) {
            return res.status(404).json({ success: false, message: "Delivery boy not found" });
        }

        // Add a small epsilon for float comparison safety
        if (amount > (deliveryBoy.pendingAdminPayout || 0) + 0.01) {
            return res.status(400).json({
                success: false,
                message: `Amount exceeds pending admin payout of ₹${deliveryBoy.pendingAdminPayout || 0}`
            });
        }

        const receipt = `PAYOUT-${Date.now()}`;
        const result = await createRazorpayOrder(receipt, amount);

        if (!result.success) {
            return res.status(400).json(result);
        }

        return res.status(200).json(result);
    } catch (error: any) {
        console.error("Error creating admin payout order:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/**
 * Verify Admin Payout (Razorpay)
 */
export const verifyAdminPayout = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const {
            razorpayOrderId,
            razorpayPaymentId,
            razorpaySignature,
        } = req.body;

        // 1. Verify Signature
        const isValid = verifyPaymentSignature(razorpayOrderId, razorpayPaymentId, razorpaySignature);
        if (!isValid) {
            throw new Error("Invalid payment signature");
        }

        // Use the amount Razorpay actually received, never the client-sent value
        const rzpPayment = await fetchRazorpayPayment(razorpayPaymentId);
        if (rzpPayment.order_id !== razorpayOrderId || !['captured', 'authorized'].includes(rzpPayment.status)) {
            throw new Error("Payment not successful");
        }
        const result = await settleRiderPayout({
            deliveryBoyId,
            amount: rzpPayment.amount / 100,
            paymentId: razorpayPaymentId,
            remark: "Razorpay Online Payout",
        });
        if (result.alreadySettled) {
            throw new Error("This payment has already been processed");
        }

        return res.status(200).json({
            success: true,
            message: "Admin payout verified and processed successfully"
        });
    } catch (error: any) {
        console.error("Error verifying admin payout:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
/**
 * Submit Offline Payout (UPI/QR)
 */
export const submitOfflinePayout = async (req: Request, res: Response) => {
    try {
        const deliveryBoyId = req.user!.userId;
        const { amount, utrNumber, paymentScreenshot, remark } = req.body;

        if (!amount || !utrNumber || !paymentScreenshot) {
            return res.status(400).json({
                success: false,
                message: "Amount, UTR number, and payment screenshot are required"
            });
        }

        // Verify delivery boy exists
        const deliveryBoy = await Delivery.findById(deliveryBoyId);
        if (!deliveryBoy) {
            return res.status(404).json({
                success: false,
                message: "Delivery boy not found"
            });
        }

        // Check if a pending payout with this UTR already exists
        const existingPayout = await CashCollection.findOne({ utrNumber, status: "Pending" });
        if (existingPayout) {
            return res.status(400).json({
                success: false,
                message: "A pending payout with this UTR number already exists"
            });
        }

        // Create a pending cash collection record
        const collection = await CashCollection.create({
            deliveryBoy: deliveryBoyId,
            amount,
            paymentMode: "UPI",
            type: "Offline",
            status: "Pending",
            utrNumber,
            paymentScreenshot,
            remark: remark || "Offline UPI/QR Payout",
            collectedAt: new Date()
        });

        return res.status(201).json({
            success: true,
            message: "Payout submitted successfully. Admin will verify it shortly.",
            data: collection
        });
    } catch (error: any) {
        console.error("Error submitting offline payout:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};
