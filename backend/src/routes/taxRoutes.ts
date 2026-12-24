import { Router } from 'express';
import { getActiveTaxes, getAllTaxes, createTax, updateTaxStatus } from '../modules/seller/controllers/taxController';
import { authenticate, requireUserType } from '../middleware/auth';

const router = Router();

// Publicly available within the app for calculation if needed, 
// but usually requires auth
router.use(authenticate);

// Get active taxes for selection
router.get('/active', getActiveTaxes);

// Get all taxes for management
router.get('/', getAllTaxes);

// Create tax (admin only)
router.post('/', requireUserType('Admin'), createTax);

// Update tax status (admin only)
router.patch('/:id/status', requireUserType('Admin'), updateTaxStatus);

export default router;
