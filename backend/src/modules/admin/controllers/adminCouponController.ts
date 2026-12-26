import { Request, Response } from "express";
import { asyncHandler } from "../../../utils/asyncHandler";
import mongoose from "mongoose";
import Coupon from "../../../models/Coupon";
import Customer from "../../../models/Customer";

/**
 * Checks the customers a coupon is limited to. An empty list is refused, because
 * a coupon without customers is open to everyone. Returns an error message or null.
 */
const checkAllowedCustomers = async (ids: unknown): Promise<string | null> => {
  if (!Array.isArray(ids) || ids.length === 0) {
    return "Select at least one user for this coupon";
  }
  if (!ids.every((id) => typeof id === "string" && mongoose.isValidObjectId(id))) {
    return "Invalid user selected";
  }
  const uniqueIds = [...new Set(ids)];
  const found = await Customer.countDocuments({
    _id: { $in: uniqueIds },
    status: { $ne: "Deleted" },
  });
  return found === uniqueIds.length
    ? null
    : "One or more selected users no longer exist";
};

/**
 * Create a new coupon
 */
export const createCoupon = asyncHandler(
  async (req: Request, res: Response) => {
    const {
      code,
      title,
      description,
      discountType,
      discountValue,
      minimumPurchase,
      maximumDiscount,
      startDate,
      endDate,
      usageLimit,
      usageLimitPerUser,
      applicableTo,
      applicableIds,
      allowedCustomers,
    } = req.body;

    if (!code || !discountType || !discountValue || !startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message:
          "Code, discount type, discount value, start date, and end date are required",
      });
    }

    if (!["Percentage", "Fixed"].includes(discountType)) {
      return res.status(400).json({
        success: false,
        message: "Discount type must be Percentage or Fixed",
      });
    }

    if (discountType === "Percentage" && discountValue > 100) {
      return res.status(400).json({
        success: false,
        message: "Percentage discount cannot exceed 100%",
      });
    }

    if (allowedCustomers !== undefined) {
      const customersError = await checkAllowedCustomers(allowedCustomers);
      if (customersError) {
        return res.status(400).json({ success: false, message: customersError });
      }
    }

    const start = new Date(startDate);
    start.setHours(0, 0, 0, 0);

    const end = new Date(endDate);
    end.setHours(23, 59, 59, 999);

    const coupon = await Coupon.create({
      code: code.toUpperCase(),
      title,
      description,
      discountType,
      discountValue,
      minimumPurchase,
      maximumDiscount,
      startDate: start,
      endDate: end,
      usageLimit,
      usageLimitPerUser,
      applicableTo: applicableTo || "All",
      applicableIds,
      allowedCustomers,
      createdBy: req.user?.userId,
      isActive: req.body.isActive !== undefined ? req.body.isActive : true,
    });

    return res.status(201).json({
      success: true,
      message: "Coupon created successfully",
      data: coupon,
    });
  }
);

/**
 * Get all coupons
 */
export const getCoupons = asyncHandler(async (req: Request, res: Response) => {
  const {
    page = 1,
    limit = 10,
    isActive,
    search,
    sortBy = "createdAt",
    sortOrder = "desc",
  } = req.query;

  const query: any = {};

  if (isActive !== undefined) query.isActive = isActive === "true";
  if (search) {
    query.$or = [
      { code: { $regex: search as string, $options: "i" } },
      { title: { $regex: search as string, $options: "i" } },
      { description: { $regex: search as string, $options: "i" } },
    ];
  }

  const sort: any = {};
  sort[sortBy as string] = sortOrder === "asc" ? 1 : -1;

  const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

  const [coupons, total] = await Promise.all([
    Coupon.find(query)
      .populate("createdBy", "firstName lastName")
      .populate("allowedCustomers", "name phone")
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit as string)),
    Coupon.countDocuments(query),
  ]);

  return res.status(200).json({
    success: true,
    message: "Coupons fetched successfully",
    data: coupons,
    pagination: {
      page: parseInt(page as string),
      limit: parseInt(limit as string),
      total,
      pages: Math.ceil(total / parseInt(limit as string)),
    },
  });
});

/**
 * Get coupon by ID
 */
export const getCouponById = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const coupon = await Coupon.findById(id).populate(
      "createdBy",
      "firstName lastName"
    );

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Coupon not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Coupon fetched successfully",
      data: coupon,
    });
  }
);

/**
 * Update coupon
 */
export const updateCoupon = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;
    const updateData = req.body;

    if (updateData.allowedCustomers !== undefined) {
      const customersError = await checkAllowedCustomers(updateData.allowedCustomers);
      if (customersError) {
        return res.status(400).json({ success: false, message: customersError });
      }
    }

    // Convert code to uppercase if provided
    if (updateData.code) {
      updateData.code = updateData.code.toUpperCase();
    }

    // Convert dates if provided
    if (updateData.startDate) {
      const start = new Date(updateData.startDate);
      start.setHours(0, 0, 0, 0);
      updateData.startDate = start;
    }
    if (updateData.endDate) {
      const end = new Date(updateData.endDate);
      end.setHours(23, 59, 59, 999);
      updateData.endDate = end;
    }

    const coupon = await Coupon.findByIdAndUpdate(id, updateData, {
      new: true,
      runValidators: true,
    }).populate("createdBy", "firstName lastName");

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Coupon not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Coupon updated successfully",
      data: coupon,
    });
  }
);

/**
 * Delete coupon
 */
export const deleteCoupon = asyncHandler(
  async (req: Request, res: Response) => {
    const { id } = req.params;

    const coupon = await Coupon.findByIdAndDelete(id);

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Coupon not found",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Coupon deleted successfully",
    });
  }
);

/**
 * Validate coupon
 */
export const validateCoupon = asyncHandler(
  async (req: Request, res: Response) => {
    const { code, amount, userId: _userId } = req.body;

    if (!code || !amount) {
      return res.status(400).json({
        success: false,
        message: "Coupon code and amount are required",
      });
    }

    const coupon = await Coupon.findOne({ code: code.toUpperCase() });

    if (!coupon) {
      return res.status(404).json({
        success: false,
        message: "Invalid coupon code",
      });
    }

    // Check if coupon is active
    if (!coupon.isActive) {
      return res.status(400).json({
        success: false,
        message: "Coupon is not active",
      });
    }

    // Check date validity
    const now = new Date();
    if (now < coupon.startDate || now > coupon.endDate) {
      return res.status(400).json({
        success: false,
        message: "Coupon is not valid at this time",
      });
    }

    // Check usage limit
    if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
      return res.status(400).json({
        success: false,
        message: "Coupon usage limit exceeded",
      });
    }

    // Check minimum purchase
    if (coupon.minimumPurchase && amount < coupon.minimumPurchase) {
      return res.status(400).json({
        success: false,
        message: `Minimum purchase of ₹${coupon.minimumPurchase} required`,
      });
    }

    // Calculate discount
    let discount = 0;
    if (coupon.discountType === "Percentage") {
      discount = (amount * coupon.discountValue) / 100;
      if (coupon.maximumDiscount && discount > coupon.maximumDiscount) {
        discount = coupon.maximumDiscount;
      }
    } else {
      discount = coupon.discountValue;
    }

    return res.status(200).json({
      success: true,
      message: "Coupon is valid",
      data: {
        coupon: coupon.toObject(),
        discount,
        finalAmount: amount - discount,
      },
    });
  }
);
