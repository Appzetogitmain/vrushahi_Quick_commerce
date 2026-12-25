import WalletTransaction from '../models/WalletTransaction';
import WithdrawRequest from '../models/WithdrawRequest';
import Seller from '../models/Seller';
import Delivery from '../models/Delivery';
import AppSettings from '../models/AppSettings';
import PlatformWallet from '../models/PlatformWallet';
import mongoose from 'mongoose';
import { getSellerFunds } from './gstService';
import { withReadableDescriptions } from "../utils/orderNumber";

/**
 * Credit wallet
 */
export const creditWallet = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    amount: number,
    description: string,
    relatedOrderId?: string,
    relatedCommissionId?: string,
    session?: mongoose.ClientSession,
    skipBalanceUpdate?: boolean,
    isLocked?: boolean,
    lockExpiresAt?: Date,
    referenceType?: 'Order' | 'Return' | 'Refund' | 'CommissionRelease',
    referenceId?: string,
    paymentMethod?: string
) => {
    try {
        // Generate unique reference
        const reference = `CR-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

        // Create transaction record
        const transaction = new WalletTransaction({
            userId,
            userType,
            amount,
            type: 'Credit',
            description,
            status: 'Completed',
            reference,
            relatedOrder: relatedOrderId,
            relatedCommission: relatedCommissionId,
            isLocked: isLocked || false,
            lockExpiresAt,
            referenceType,
            referenceId,
            paymentMethod,
        });

        if (session) {
            await transaction.save({ session });
        } else {
            await transaction.save();
        }

        // Update user balance
        if (!skipBalanceUpdate) {
            const Model: any = userType === 'SELLER' ? Seller : Delivery;
            let updateQuery: any;

            if (userType === 'SELLER') {
                if (isLocked) {
                    updateQuery = { $inc: { lockedBalance: amount, lifetimeEarnings: amount } };
                } else {
                    updateQuery = { $inc: { balance: amount, lifetimeEarnings: amount } };
                }
            } else {
                updateQuery = { $inc: { balance: amount } };
            }

            if (session) {
                await Model.findByIdAndUpdate(userId, updateQuery, { session });
            } else {
                await Model.findByIdAndUpdate(userId, updateQuery);
            }
        }

        // Update Platform Wallet tracking
        try {
            const platformWallet = await PlatformWallet.getWallet();
            if (userType === 'SELLER') {
                platformWallet.sellerPendingPayouts += amount;
            } else {
                platformWallet.deliveryBoyPendingPayouts += amount;
            }
            if (session) {
                await platformWallet.save({ session });
            } else {
                await platformWallet.save();
            }
        } catch (pwError) {
            console.error("Error updating platform wallet in creditWallet:", pwError);
        }

        return {
            success: true,
            message: 'Wallet credited successfully',
            data: {
                transactionId: transaction._id,
                newBalance: await getWalletBalance(userId, userType),
            },
        };
    } catch (error: any) {
        console.error('Error crediting wallet:', error);
        return {
            success: false,
            message: error.message || 'Failed to credit wallet',
        };
    }
};

/**
 * Debit wallet
 */
export const debitWallet = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    amount: number,
    description: string,
    relatedOrderId?: string,
    session?: mongoose.ClientSession,
    fromLocked?: boolean,
    allowNegative?: boolean,
    referenceType?: 'Order' | 'Return' | 'Refund' | 'CommissionRelease',
    referenceId?: string
) => {
    try {
        // Check balance if negative is not allowed
        if (!allowNegative) {
            let currentBalance = 0;
            if (userType === 'SELLER') {
                const seller = await Seller.findById(userId).session(session || null as any);
                if (!seller) throw new Error('Seller not found');
                currentBalance = fromLocked ? (seller.lockedBalance || 0) : (seller.balance || 0);
            } else {
                currentBalance = await getWalletBalance(userId, userType);
            }
            if (currentBalance < amount) {
                throw new Error('Insufficient wallet balance');
            }
        }

        // Generate unique reference
        const reference = `DR-${Date.now()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;

        // Create transaction record
        const transaction = new WalletTransaction({
            userId,
            userType,
            amount,
            type: 'Debit',
            description,
            status: 'Completed',
            reference,
            relatedOrder: relatedOrderId,
            referenceType,
            referenceId,
        });

        if (session) {
            await transaction.save({ session });
        } else {
            await transaction.save();
        }

        // Update user balance
        const Model: any = userType === 'SELLER' ? Seller : Delivery;
        let updateQuery: any;

        const incObj: any = {};
        if (userType === 'SELLER' && (referenceType === 'Return' || referenceType === 'Refund')) {
            incObj.lifetimeEarnings = -amount;
        }

        if (userType === 'SELLER' && fromLocked) {
            const seller = await Seller.findById(userId).session(session || null as any);
            if (!seller) throw new Error('Seller not found');
            const lockedBal = seller.lockedBalance || 0;
            if (lockedBal >= amount) {
                incObj.lockedBalance = -amount;
                updateQuery = { $inc: incObj };
            } else {
                const remainder = amount - lockedBal;
                incObj.balance = -remainder;
                updateQuery = {
                    $set: { lockedBalance: 0 },
                    $inc: incObj
                };
            }
        } else {
            incObj.balance = -amount;
            updateQuery = { $inc: incObj };
        }

        if (session) {
            await Model.findByIdAndUpdate(userId, updateQuery, { session });
        } else {
            await Model.findByIdAndUpdate(userId, updateQuery);
        }

        // Update Platform Wallet tracking
        try {
            const platformWallet = await PlatformWallet.getWallet();
            if (userType === 'SELLER') {
                platformWallet.sellerPendingPayouts = Math.max(0, platformWallet.sellerPendingPayouts - amount);
            } else {
                platformWallet.deliveryBoyPendingPayouts = Math.max(0, platformWallet.deliveryBoyPendingPayouts - amount);
            }
            if (session) {
                await platformWallet.save({ session });
            } else {
                await platformWallet.save();
            }
        } catch (pwError) {
            console.error("Error updating platform wallet in debitWallet:", pwError);
        }

        return {
            success: true,
            message: 'Wallet debited successfully',
            data: {
                transactionId: transaction._id,
                newBalance: await getWalletBalance(userId, userType),
            },
        };
    } catch (error: any) {
        console.error('Error debiting wallet:', error);
        return {
            success: false,
            message: error.message || 'Failed to debit wallet',
        };
    }
};

/**
 * Get wallet balance
 */
export const getWalletBalance = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY'
): Promise<number> => {
    try {
        const Model: any = userType === 'SELLER' ? Seller : Delivery;
        const user = await Model.findById(userId);

        if (!user) {
            throw new Error('User not found');
        }

        return user.balance || 0;
    } catch (error) {
        console.error('Error getting wallet balance:', error);
        return 0;
    }
};

/**
 * Get wallet transactions
 */
export const getWalletTransactions = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    page: number = 1,
    limit: number = 20
) => {
    try {
        const skip = (page - 1) * limit;

        const transactions = await WalletTransaction.find({ userId, userType })
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate('relatedOrder', 'orderNumber')
            .populate('relatedCommission', 'commissionAmount');

        const total = await WalletTransaction.countDocuments({ userId, userType });

        return {
            success: true,
            data: {
                transactions: await withReadableDescriptions(transactions),
                pagination: {
                    page,
                    limit,
                    total,
                    pages: Math.ceil(total / limit),
                },
            },
        };
    } catch (error: any) {
        console.error('Error getting wallet transactions:', error);
        return {
            success: false,
            message: error.message || 'Failed to get wallet transactions',
        };
    }
};

/**
 * Validate withdrawal request
 */
export const validateWithdrawal = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    amount: number,
    paymentMethod: 'Bank Transfer' | 'UPI'
) => {
    try {
        // Check minimum withdrawal amount
        const settings = await AppSettings.findOne();
        const minAmount = settings?.minimumWithdrawalAmount || 100;

        if (amount < minAmount) {
            return {
                success: false,
                message: `Minimum withdrawal amount is ₹${minAmount}`,
            };
        }

        // Check balance
        const balance = await getWalletBalance(userId, userType);
        if (balance < amount) {
            return {
                success: false,
                message: 'Insufficient wallet balance',
            };
        }
        if (userType === 'SELLER') {
            const { withdrawable, gstOnHold } = await getSellerFunds(userId);
            if (withdrawable < amount) {
                return {
                    success: false,
                    message: `₹${gstOnHold.toFixed(2)} is on hold for pending GST. You can withdraw up to ₹${withdrawable.toFixed(2)}.`,
                };
            }
        }

        // Check for pending withdrawal requests
        const pendingRequests = await WithdrawRequest.countDocuments({
            userId,
            userType,
            status: 'Pending',
        });

        if (pendingRequests > 0) {
            return {
                success: false,
                message: 'You have a pending withdrawal request. Please wait for it to be processed.',
            };
        }

        // Check bank details
        const Model: any = userType === 'SELLER' ? Seller : Delivery;
        const user = await Model.findById(userId);

        if (!user) {
            return {
                success: false,
                message: 'User not found',
            };
        }

        const ifsc = (user as any).ifsc || (user as any).ifscCode;
        if (paymentMethod === 'Bank Transfer') {
            if (!user.accountNumber || !ifsc || !user.accountName || !user.bankName) {
                return {
                    success: false,
                    message: 'Please complete your bank account details in your Profile before requesting withdrawal.',
                };
            }
        } else if (paymentMethod === 'UPI') {
            if (!(user as any).upiId) {
                return {
                    success: false,
                    message: 'Please add your UPI ID in your Profile before requesting withdrawal via UPI.',
                };
            }
        }

        return {
            success: true,
            message: 'Withdrawal request is valid',
        };
    } catch (error: any) {
        console.error('Error validating withdrawal:', error);
        return {
            success: false,
            message: error.message || 'Failed to validate withdrawal',
        };
    }
};

/**
 * Create withdrawal request
 */
export const createWithdrawalRequest = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    amount: number,
    paymentMethod: 'Bank Transfer' | 'UPI'
) => {
    try {
        // Get user details first for validation context
        const Model: any = userType === 'SELLER' ? Seller : Delivery;
        const user = await Model.findById(userId);

        if (!user) {
            throw new Error('User not found');
        }

        // Validate withdrawal
        const validation = await validateWithdrawal(userId, userType, amount, paymentMethod);
        if (!validation.success) {
            return validation;
        }

        // Create account details string
        let accountDetails = '';
        if (paymentMethod === 'Bank Transfer') {
            const ifsc = (user as any).ifsc || (user as any).ifscCode;
            const accountName = (user as any).accountName || '';
            accountDetails = `Name: ${accountName}, Bank: ${user.bankName}, Acc: ${user.accountNumber}, IFSC: ${ifsc}`;
        } else {
            accountDetails = `UPI ID: ${(user as any).upiId}`;
        }

        // Create withdrawal request
        const withdrawRequest = new WithdrawRequest({
            userId,
            userType,
            amount,
            status: 'Pending',
            paymentMethod,
            accountDetails,
        });

        await withdrawRequest.save();

        return {
            success: true,
            message: 'Withdrawal request created successfully',
            data: withdrawRequest,
        };
    } catch (error: any) {
        console.error('Error creating withdrawal request:', error);
        return {
            success: false,
            message: error.message || 'Failed to create withdrawal request',
        };
    }
};

/**
 * Get withdrawal requests
 */
export const getWithdrawalRequests = async (
    userId: string,
    userType: 'SELLER' | 'DELIVERY_BOY',
    status?: string
) => {
    try {
        const query: any = { userId, userType };
        if (status) {
            query.status = status;
        }

        const requests = await WithdrawRequest.find(query)
            .sort({ createdAt: -1 })
            .populate('processedBy', 'name email');

        return {
            success: true,
            data: requests,
        };
    } catch (error: any) {
        console.error('Error getting withdrawal requests:', error);
        return {
            success: false,
            message: error.message || 'Failed to get withdrawal requests',
        };
    }
};
