import { Request, Response } from 'express';
import { asyncHandler } from '../../../utils/asyncHandler';
import SubscriptionPlan from '../../../models/SubscriptionPlan';
import SellerSubscription from '../../../models/SellerSubscription';
import Seller from '../../../models/Seller';
import { getSubscriptionStats } from '../../../services/subscriptionService';

/**
 * Error carrying its HTTP status. The global error handler reads
 * err.statusCode; a bare res.status(400) before throwing was overwritten to 500.
 */
function httpError(statusCode: number, message: string) {
  const err: any = new Error(message);
  err.statusCode = statusCode;
  return err;
}

/** Plans that have not been (soft) deleted */
const notDeleted = { isDeleted: { $ne: true } };

/** Case-insensitive "contains" filter for the search box, or null when it is empty */
const getSearchFilter = (search: unknown) => {
  const text = typeof search === 'string' ? search.trim() : '';
  return text ? { $regex: text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' } : null;
};

const SUBSCRIPTION_STATUSES = ['Active', 'Expired', 'Cancelled'];

// @desc    Get all subscription plans
// @route   GET /api/admin/subscription-plans
// @access  Private/Admin
export const getSubscriptionPlans = asyncHandler(async (req: Request, res: Response) => {
  const search = getSearchFilter(req.query.search);
  const plans = await SubscriptionPlan.find({
    ...notDeleted,
    ...(search && { $or: [{ name: search }, { description: search }] }),
  }).sort({ duration: 1, actualPrice: 1 });
  res.json({ success: true, data: plans });
});

// @desc    Create subscription plan
// @route   POST /api/admin/subscription-plans
// @access  Private/Admin
export const createSubscriptionPlan = asyncHandler(async (req: Request, res: Response) => {
  const { name, duration, actualPrice, discountedPrice, description, isActive } = req.body;

  const plan = new SubscriptionPlan({
    name,
    duration,
    actualPrice,
    discountedPrice,
    description,
    isActive: isActive !== undefined ? isActive : true,
  });

  const createdPlan = await plan.save();
  res.status(201).json({ success: true, data: createdPlan });
});

// @desc    Update subscription plan
// @route   PUT /api/admin/subscription-plans/:id
// @access  Private/Admin
export const updateSubscriptionPlan = asyncHandler(async (req: Request, res: Response) => {
  const plan = await SubscriptionPlan.findOne({ _id: req.params.id, ...notDeleted });

  if (plan) {
    plan.name = req.body.name || plan.name;
    plan.duration = req.body.duration !== undefined ? req.body.duration : plan.duration;
    plan.actualPrice = req.body.actualPrice !== undefined ? req.body.actualPrice : plan.actualPrice;
    plan.discountedPrice = req.body.discountedPrice !== undefined ? req.body.discountedPrice : plan.discountedPrice;
    plan.description = req.body.description !== undefined ? req.body.description : plan.description;
    plan.isActive = req.body.isActive !== undefined ? req.body.isActive : plan.isActive;

    const updatedPlan = await plan.save();
    res.json({ success: true, data: updatedPlan });
  } else {
    throw httpError(404, 'Subscription plan not found');
  }
});

// @desc    Toggle subscription plan status
// @route   PATCH /api/admin/subscription-plans/:id/toggle
// @access  Private/Admin
export const toggleSubscriptionPlanStatus = asyncHandler(async (req: Request, res: Response) => {
  const plan = await SubscriptionPlan.findOne({ _id: req.params.id, ...notDeleted });

  if (plan) {
    plan.isActive = !plan.isActive;
    const updatedPlan = await plan.save();
    res.json({ success: true, data: updatedPlan });
  } else {
    throw httpError(404, 'Subscription plan not found');
  }
});

// @desc    Delete subscription plan
// @route   DELETE /api/admin/subscription-plans/:id
// @access  Private/Admin
export const deleteSubscriptionPlan = asyncHandler(async (req: Request, res: Response) => {
  const plan = await SubscriptionPlan.findOne({ _id: req.params.id, isDeleted: { $ne: true } });
  if (!plan) throw httpError(404, 'Subscription plan not found');

  // 1. Never remove a plan someone is currently paying for / using.
  const activeCount = await SellerSubscription.countDocuments({
    plan: plan._id,
    status: 'Active',
    expiryDate: { $gt: new Date() },
  });
  if (activeCount > 0) {
    throw httpError(
      400,
      `Cannot delete this plan: ${activeCount} seller(s) have an active subscription on it. Disable it instead so no new sellers can buy it.`
    );
  }

  // 2. Nor one a seller has chosen and is still waiting to pay for.
  const waitingSellers = await Seller.find(
    { selectedPlanId: plan._id, subscriptionStatus: { $in: ['Pending', 'Active'] } },
    { storeName: 1 }
  ).limit(5);
  if (waitingSellers.length > 0) {
    const names = waitingSellers.map((s: any) => s.storeName).join(', ');
    throw httpError(
      400,
      `Cannot delete this plan: seller(s) ${names} selected it and have not completed payment yet. Disable it instead.`
    );
  }

  // 3. Expired/cancelled history only: archive instead of erasing, so past
  //    subscriptions and payment records still show which plan they were.
  const historyCount = await SellerSubscription.countDocuments({ plan: plan._id });
  if (historyCount > 0) {
    plan.isDeleted = true;
    plan.isActive = false;
    plan.deletedAt = new Date();
    await plan.save();
    res.json({
      success: true,
      message: `Plan deleted. Its ${historyCount} past subscription record(s) are kept for history.`,
    });
    return;
  }

  // 4. Never used: remove it completely.
  await plan.deleteOne();
  res.json({ success: true, message: 'Plan deleted' });
});

// @desc    Get subscription statistics
// @route   GET /api/admin/subscriptions/stats
// @access  Private/Admin
export const getAdminSubscriptionStats = asyncHandler(async (_req: Request, res: Response) => {
  const stats = await getSubscriptionStats();
  res.json({ success: true, data: stats });
});

// @desc    Get all seller subscriptions
// @route   GET /api/admin/subscriptions
// @access  Private/Admin
export const getAllSellerSubscriptions = asyncHandler(async (req: Request, res: Response) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 10;
  const skip = (page - 1) * limit;

  const query: any = {};
  const { status } = req.query;
  if (status) {
    if (!SUBSCRIPTION_STATUSES.includes(status as string)) throw httpError(400, 'Invalid status');
    query.status = status;
  }
  const search = getSearchFilter(req.query.search);
  if (search) {
    const sellerIds = await Seller.find({
      $or: [{ storeName: search }, { sellerName: search }],
    }).distinct('_id');
    query.$or = [
      { razorpayOrderId: search },
      { planName: search },
      { seller: { $in: sellerIds } },
    ];
  }

  const subscriptions = await SellerSubscription.find(query)
    .populate('seller', 'sellerName storeName email mobile status')
    .sort({ createdAt: -1 })
    .limit(limit)
    .skip(skip);

  const total = await SellerSubscription.countDocuments(query);

  res.json({ 
    success: true, 
    data: subscriptions,
    pagination: {
      total,
      page,
      pages: Math.ceil(total / limit)
    }
  });
});
