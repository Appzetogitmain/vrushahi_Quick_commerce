// @ts-nocheck
import { Request, Response } from 'express';
import Seller from '../../../models/Seller';
import WalletTransaction from '../../../models/WalletTransaction';
import WithdrawRequest from '../../../models/WithdrawRequest';
import OrderItem from '../../../models/OrderItem';
import Commission from '../../../models/Commission';
import { asyncHandler } from '../../../utils/asyncHandler';
import mongoose from 'mongoose';
import { getOrderNumber, withReadableDescriptions } from "../../../utils/orderNumber";

/**
 * Get seller's wallet statistics
 */
export const getWalletStats = asyncHandler(async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;

    const seller = await Seller.findById(sellerId).select('balance lockedBalance');
    if (!seller) {
        return res.status(404).json({ success: false, message: 'Seller not found' });
    }

    // Calculate total earnings (sum of all credit transactions from orders)
    const earningsData = await WalletTransaction.aggregate([
        { $match: { sellerId: new mongoose.Types.ObjectId(sellerId), type: 'Credit', description: { $regex: /Order/i } } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    // Calculate total withdrawn (sum of all completed withdrawal requests)
    const withdrawnData = await WithdrawRequest.aggregate([
        { $match: { sellerId: new mongoose.Types.ObjectId(sellerId), status: 'Completed' } },
        { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);

    // Pending settlements (OrderItem total - net earnings if not yet settled in wallet)
    // For simplicity, we'll fetch items assigned to this seller that are not 'Cancelled' but not yet reflected in wallet balance if applicable
    // In a real system, this would be more complex. Here we use delivered/shipped orders not yet settled.
    const pendingData = await OrderItem.aggregate([
        {
            $match: {
                sellerId: new mongoose.Types.ObjectId(sellerId),
                status: { $in: ['Confirmed', 'Shipped', 'On the way'] }
            }
        },
        { $group: { _id: null, total: { $sum: '$subtotal' } } }
    ]);

    // Fetch locked transactions to determine pendingReleaseAmount and nextReleaseDate
    const lockedTransactions = await WalletTransaction.find({
        sellerId: new mongoose.Types.ObjectId(sellerId),
        isLocked: true,
        type: 'Credit'
    }).sort({ lockExpiresAt: 1 });

    const pendingReleaseAmount = Math.round(lockedTransactions.reduce((acc, tx) => acc + (tx.amount || 0), 0) * 100) / 100;
    const nextReleaseDate = lockedTransactions.length > 0 ? lockedTransactions[0].lockExpiresAt : null;

    return res.status(200).json({
        success: true,
        data: {
            availableBalance: seller.balance || 0,
            lockedBalance: seller.lockedBalance || 0,
            pendingReleaseAmount,
            nextReleaseDate,
            totalEarnings: earningsData[0]?.total || 0,
            pendingSettlement: pendingData[0]?.total || 0,
            totalWithdrawn: withdrawnData[0]?.total || 0,
        }
    });
});

/**
 * Get wallet transactions
 */
export const getTransactions = asyncHandler(async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;
    const { page = 1, limit = 10, type, status, searchQuery, fromDate, toDate } = req.query;

    const query: any = { sellerId };

    if (type) query.type = type;
    if (status) query.status = status;
    if (searchQuery) {
        query.$or = [
            { description: { $regex: searchQuery, $options: 'i' } },
            { reference: { $regex: searchQuery, $options: 'i' } }
        ];
    }

    if (fromDate || toDate) {
        query.createdAt = {};
        if (fromDate) query.createdAt.$gte = new Date(fromDate as string);
        if (toDate) query.createdAt.$lte = new Date(toDate as string);
    }

    const transactions = await WalletTransaction.find(query)
        .sort({ createdAt: -1 })
        .skip((Number(page) - 1) * Number(limit))
        .limit(Number(limit));

    const total = await WalletTransaction.countDocuments(query);

    return res.status(200).json({
        success: true,
        data: {
            transactions: await withReadableDescriptions(transactions),
            pagination: {
                total,
                page: Number(page),
                limit: Number(limit),
                pages: Math.ceil(total / Number(limit))
            }
        }
    });
});

/**
 * Get withdrawal requests
 */
export const getWithdrawalRequests = asyncHandler(async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;
    const { page = 1, limit = 10, status } = req.query;

    const query: any = { sellerId };
    if (status && status !== 'All') query.status = status;

    const requests = await WithdrawRequest.find(query)
        .sort({ createdAt: -1 })
        .skip((Number(page) - 1) * Number(limit))
        .limit(Number(limit));

    const total = await WithdrawRequest.countDocuments(query);

    return res.status(200).json({
        success: true,
        data: {
            requests,
            pagination: {
                total,
                page: Number(page),
                limit: Number(limit),
                pages: Math.ceil(total / Number(limit))
            }
        }
    });
});

/**
 * Create withdrawal request
 */
export const createWithdrawalRequest = asyncHandler(async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;
    const { amount, paymentMethod, accountDetails } = req.body;

    if (!amount || amount <= 0) {
        return res.status(400).json({ success: false, message: 'Invalid withdrawal amount' });
    }

    if (!accountDetails) {
        return res.status(400).json({ success: false, message: 'Account details are required' });
    }

    const seller = await Seller.findById(sellerId);
    if (!seller) {
        return res.status(404).json({ success: false, message: 'Seller not found' });
    }

    if (seller.balance < amount) {
        return res.status(400).json({ success: false, message: 'Insufficient balance' });
    }

    // Start transaction session if needed, but for now simple update
    // Create the request
    const withdrawRequest = await WithdrawRequest.create({
        sellerId,
        amount,
        paymentMethod,
        accountDetails,
        status: 'Pending'
    });

    // Deduct from balance immediately to "hold" it (or handle on approval)
    // Usually it's better to deduct on approval, but here we'll follow common practice of deducting and showing as pending
    seller.balance -= amount;
    await seller.save();

    // Log as a debit transaction
    await WalletTransaction.create({
        sellerId,
        amount,
        type: 'Debit',
        description: `Withdrawal Request - #${String(withdrawRequest._id).slice(-8).toUpperCase()}`,
        reference: `WD-${Date.now()}`,
        status: 'Pending'
    });

    return res.status(201).json({
        success: true,
        message: 'Withdrawal request submitted successfully',
        data: withdrawRequest
    });
});

/**
 * Get order earnings
 */
export const getOrderEarnings = asyncHandler(async (req: Request, res: Response) => {
    const sellerId = (req as any).user.userId;
    const { page = 1, limit = 10, status } = req.query;

    const query: any = { seller: sellerId, type: 'SELLER' };
    if (status && status !== 'All') query.status = status === 'Settled' ? 'Paid' : 'Pending';

    const earnings = await Commission.find(query)
        .populate('order', 'orderNumber')
        .populate('orderItem', 'productName')
        .sort({ createdAt: -1 })
        .skip((Number(page) - 1) * Number(limit))
        .limit(Number(limit));

    const total = await Commission.countDocuments(query);

    const formattedEarnings = earnings.map(record => ({
        id: record._id,
        orderId: getOrderNumber(record.order),
        source: record.orderItem?.productName,
        amount: record.orderAmount,
        commission: record.commissionAmount,
        netEarning: record.orderAmount - record.commissionAmount,
        date: record.createdAt,
        status: record.status === 'Paid' ? 'Settled' : record.status
    }));

    return res.status(200).json({
        success: true,
        data: {
            earnings: formattedEarnings,
            pagination: {
                total,
                page: Number(page),
                limit: Number(limit),
                pages: Math.ceil(total / Number(limit))
            }
        }
    });
});
