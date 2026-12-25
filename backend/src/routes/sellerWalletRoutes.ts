import { Router } from 'express';
import * as walletController from '../modules/seller/controllers/sellerWalletController';
import * as gstController from '../modules/seller/controllers/sellerGstController';
import { authenticate, requireUserType } from '../middleware/auth';

const router = Router();

router.use(authenticate);
router.use(requireUserType('Seller'));

router.get('/balance', walletController.getBalance);
router.get('/transactions', walletController.getTransactions);
router.post('/withdraw', walletController.requestWithdrawal);
router.get('/withdrawals', walletController.getWithdrawals);
router.get('/commissions', walletController.getCommissions);

// GST owed to the admin
router.get('/gst', gstController.getMyGst);
router.post('/gst/pay', gstController.createPayment);
router.post('/gst/verify', gstController.verifyPayment);

export default router;
